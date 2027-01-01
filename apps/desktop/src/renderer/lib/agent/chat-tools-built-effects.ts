import type { ChatToolDeps } from "@/lib/agent/chat-tool-deps";
import { automationError } from "@/lib/agent/change-effects";
import { mixOfChannels } from "@/lib/agent/chat-tools-mix";
import { hearMixChange } from "@/lib/agent/hear-mix";
import { findMixChannel, isAutomated, type MixChannel } from "@/lib/agent/mix-channel";
import { checkRecipe } from "@/lib/audio/recipe-check";
import type { AgentToolInput } from "@composer/assistant/agent-tools";
import type { EffectRecipeInput } from "@composer/assistant/effect-recipe-input";
import { applyPatches, type ChannelMix, type Project, type ProjectPatch } from "@composer/song";
import { hasAutomationTarget, insertAutomationTarget, parseRecipeTarget } from "@composer/song/automation-targets";
import { createRecipeInsert, recipeKnobValue, withRecipeValues } from "@composer/song/recipe-knobs";
import { recipeSchema } from "@composer/song/recipe-program";
import { withNewRecipe } from "@composer/song/recipe-versions";
import type { Recipe } from "@composer/song/recipes";
import { MAX_TRACK_INSERTS, moveTrackInsert, type RecipeInsert } from "@composer/song/track-inserts";

type ToolResult = Record<string, unknown>;
type Found<T> = ({ ok: true } & T) | { ok: false; error: string };

const fail = (error: string) => ({ ok: false, error: `Nothing changed. ${error}` }) as const;

/** Any level does here. The check finds the real one. */
const SOME_LEVEL = 1;

function findChannel(project: Project, trackId: string): Found<{ channel: MixChannel }> {
  const channel = findMixChannel(project, trackId);
  if (!channel) return fail(`Track not found: ${trackId}.`);
  if (project.sharedEffects.some(({ id }) => id === trackId)) {
    return fail(`"${channel.name}" is a shared effect, which can't have a built one. Put it on a track, a group or "master".`);
  }
  return { ok: true, channel };
}

function findBuiltEffect(
  project: Project,
  { trackId, effectId }: { trackId: string; effectId: string },
): Found<{ channel: MixChannel; insert: RecipeInsert }> {
  const found = findChannel(project, trackId);
  if (!found.ok) return found;
  const insert = found.channel.inserts.find(({ id }) => id === effectId);
  if (insert?.type !== "recipe") return fail(`"${found.channel.name}" has no built effect with id ${effectId}.`);
  return { ...found, insert };
}

/** What chat models often leave to be understood: a write is named like its line, and choices can come in any order. */
const asMeant = ({ startsUnchanged: _, ...effect }: EffectRecipeInput) => ({
  ...effect,
  level: effect.level ?? SOME_LEVEL,
  knobs: effect.knobs.map((knob) =>
    knob.choices ? { ...knob, choices: [...new Set(knob.choices)].sort((one, other) => one - other) } : knob,
  ),
  blocks: effect.blocks.map((block) => (block.block === "write" ? { ...block, line: block.line ?? block.id } : block)),
});

/** Reads what the chat wrote, and plays it before the user does. */
async function toRecipe(input: EffectRecipeInput, deps: ChatToolDeps): Promise<Found<{ recipe: Recipe }>> {
  const parsed = recipeSchema.safeParse(asMeant(input));
  if (!parsed.success) {
    const problems = parsed.error.issues.slice(0, 5).map(({ path, message }) => {
      const block = path[0] === "blocks" ? input.blocks[Number(path[1])] : undefined;
      const place = block ? [`block “${block.id}” (${block.block})`, ...path.slice(2)] : path;
      return [place.join(" "), message].filter(Boolean).join(": ");
    });
    return fail(`The effect can't be played. ${problems.join(". ")}.`);
  }
  const generation = deps.getProjectGeneration();
  const check = await checkRecipe({ ...parsed.data, level: input.level }, {
    secondsPerBeat: 60 / deps.getStore().committed.tempo,
    startsUnchanged: input.startsUnchanged,
  });
  if (deps.getProjectGeneration() !== generation) return fail("Another song was opened meanwhile.");
  return check.ok ? check : fail(check.problem);
}

/** One undo step. Then listens to what it did to the song. */
async function keep(before: Project, channel: MixChannel, effectId: string, mix: ChannelMix, deps: ChatToolDeps, note: string): Promise<ToolResult> {
  const patches: ProjectPatch[] = [{ type: "setChannelMix", channelId: channel.id, mix }];
  deps.dispatch({ type: "COMMIT_PATCHES", patches });
  const after = applyPatches(before, patches);
  return {
    ok: true,
    effectId,
    tracks: mixOfChannels(after, [{ trackId: channel.id }]),
    sound: await hearMixChange(before, after, [channel.id]),
    note,
  };
}

export async function runBuildEffect(
  { trackId, position, effect }: AgentToolInput<"buildEffect">,
  deps: ChatToolDeps,
): Promise<ToolResult> {
  const made = await toRecipe(effect, deps);
  if (!made.ok) return made;
  // Only now, because the user can change the song during the check.
  const project = deps.getStore().committed;
  const found = findChannel(project, trackId);
  if (!found.ok) return found;
  const { channel } = found;
  if (channel.locked) return fail(`"${channel.name}" is locked, so its effects can't change.`);
  if (channel.inserts.length >= MAX_TRACK_INSERTS) {
    return fail(`"${channel.name}" already has ${MAX_TRACK_INSERTS} effects.`);
  }
  const insert = createRecipeInsert(made.recipe);
  const added = [...channel.inserts, insert];
  const inserts = position === undefined ? added : moveTrackInsert(added, insert.id, position - 1);
  return keep(project, channel, insert.id, { inserts }, deps, "Built the effect and put it on (undoable).");
}

export async function runGetBuiltEffect(
  request: AgentToolInput<"getBuiltEffect">,
  deps: ChatToolDeps,
): Promise<ToolResult> {
  const found = findBuiltEffect(deps.getStore().committed, request);
  if (!found.ok) return found;
  const { channel, insert } = found;
  const knobs = insert.recipe.knobs.map((knob) => ({ ...knob, value: recipeKnobValue(insert, knob) }));
  return {
    ok: true,
    track: { id: channel.id, name: channel.name },
    enabled: !insert.bypass,
    effect: { ...insert.recipe, knobs },
  };
}

export async function runChangeBuiltEffect(
  { effect, knobs = [], enabled, position, ...request }: AgentToolInput<"changeBuiltEffect">,
  deps: ChatToolDeps,
): Promise<ToolResult> {
  const made = effect && (await toRecipe(effect, deps));
  if (made && !made.ok) return made;
  // Only now, because the user can change the song during the check.
  const project = deps.getStore().committed;
  const found = findBuiltEffect(project, request);
  if (!found.ok) return found;
  const { channel, insert } = found;
  const recipe = made?.recipe ?? insert.recipe;
  if (channel.locked) return fail(`"${channel.name}" is locked, so its effects can't change.`);

  const known = new Set(recipe.knobs.map(({ id }) => id));
  const missing = knobs.find(({ id }) => !known.has(id));
  if (missing) return fail(`It has no knob with the id “${missing.id}”. It has: ${[...known].join(", ")}.`);
  const kept = Object.fromEntries(Object.entries(insert.values).filter(([id]) => known.has(id)));
  const isNew = effect !== undefined || knobs.length > 0;
  const isOn = enabled ?? (isNew || !insert.bypass);
  const changed: RecipeInsert = { ...(made ? withNewRecipe(insert, recipe, kept) : insert), bypass: !isOn };
  // A knob that a curve moves would not be heard.
  const automated = knobs
    .flatMap(({ id }) => insertAutomationTarget(changed, id) ?? [])
    .find((target) => isAutomated(channel, target));
  if (automated) return automationError(channel, automated);

  const turned = withRecipeValues(
    channel.inserts.map((other) => (other.id === insert.id ? changed : other)),
    insert.id,
    Object.fromEntries(knobs.map(({ id, value }) => [id, value])),
  );
  const inserts = position === undefined ? turned : moveTrackInsert(turned, insert.id, position - 1);
  const isOfEffect = (target: string) => parseRecipeTarget(target)?.insertId === insert.id;
  const automation = channel.automation.filter(
    ({ target }) => !isOfEffect(target) || hasAutomationTarget({ ...channel, inserts }, target),
  );
  const lost = channel.automation.length - automation.length;
  return keep(
    project,
    channel,
    insert.id,
    { inserts, automation },
    deps,
    `Changed the effect (undoable).${lost > 0 ? ` ${lost} automation curve(s) of knobs that are gone were removed, so tell the user.` : ""}`,
  );
}
