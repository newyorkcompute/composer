import { findEffect } from "@/lib/agent/change-effects";
import type { ChatToolDeps } from "@/lib/agent/chat-tool-deps";
import { barsAroundPoints, hearMixChange } from "@/lib/agent/hear-mix";
import { mixOfChannels } from "@/lib/agent/chat-tools-mix";
import type { AgentToolInput, AutomationCurve } from "@composer/assistant/agent-tools";
import {
  applyPatches,
  barsToBeats,
  beatsToBars,
  findAutomationChannel,
  type AutomationChannel,
  type Project,
  type ProjectPatch,
} from "@composer/song";
import {
  getAutomationTargetSpec,
  hasAutomationTarget,
  insertAutomationTarget,
  volumeTargetOf,
  type TrackAutomationTarget,
} from "@composer/song/automation-targets";
import {
  clearAutomationLane,
  drawAutomationPoints,
  getAutomationLane,
  MAX_AUTOMATION_POINTS_PER_LANE,
  type TrackAutomation,
} from "@composer/song/track-automation";
import { recipeKnobPosition } from "@composer/song/recipe-knobs";
import type { RecipeKnob } from "@composer/song/recipes";
import type { TrackInsertType } from "@composer/song/track-inserts";
import {
  linearTrackVolumeToDb,
  TRACK_VOLUME_MIN_DB,
  trackVolumeDbToLinear,
} from "@composer/song/track-volume";

type Result<T> = { ok: true; value: T } | { ok: false; error: string };

const fail = (error: string) => ({ ok: false, error }) as const;

/** A knob of an effect from buildEffect. */
function findBuiltKnob(
  channel: AutomationChannel,
  { effectId, knobId }: AutomationCurve,
): Result<{ target: TrackAutomationTarget; knob: RecipeKnob }> {
  const insert = channel.inserts.find(({ id }) => id === effectId);
  if (insert?.type !== "recipe") return fail(`"${channel.name}" has no built effect with that effectId.`);
  const knob = insert.recipe.knobs.find(({ id }) => id === knobId);
  const target = knob && insertAutomationTarget(insert, knob.id);
  if (!target) return fail(`${insert.recipe.name} has no knob “${knobId}” that a curve can move. One with choices can't.`);
  if (insert.bypass) return fail(`${insert.recipe.name} on "${channel.name}" is off. Turn it on first.`);
  return { ok: true, value: { target, knob } };
}

function findTarget(
  channel: AutomationChannel,
  curve: AutomationCurve,
): Result<TrackAutomationTarget> {
  const { setting, effectId } = curve;
  if (setting === "knob") {
    const found = findBuiltKnob(channel, curve);
    return found.ok ? { ok: true, value: found.value.target } : found;
  }
  if (setting === "volume") return { ok: true, value: volumeTargetOf(channel) };
  if (setting === "pan") {
    return hasAutomationTarget(channel, "track.pan")
      ? { ok: true, value: "track.pan" }
      : fail(`"${channel.name}" has no pan. Only tracks do.`);
  }
  const [type, param] = setting.split(".") as [TrackInsertType, string];
  const effect = findEffect(channel.inserts, type, effectId);
  const target = effect && insertAutomationTarget(effect, param);
  if (!target) {
    return fail(`"${channel.name}" has no such ${type}. Add one with mixTracks first.`);
  }
  if (effect.bypass) {
    return fail(`The ${type} on "${channel.name}" is off. Turn it on with mixTracks first.`);
  }
  return { ok: true, value: target };
}

function changeAutomation(
  project: Project,
  channel: AutomationChannel,
  curve: AutomationCurve,
): Result<TrackAutomation> {
  if (channel.locked) return fail(`"${channel.name}" is locked, so its automation can't change.`);
  const found = findTarget(channel, curve);
  if (!found.ok) return found;
  const target = found.value;
  const { automation } = channel;
  if (!curve.points) {
    return getAutomationLane(automation, target)
      ? { ok: true, value: clearAutomationLane({ automation, target }).automation }
      : fail(`"${channel.name}" has no ${curve.setting} automation.`);
  }

  if (curve.points.some(({ bar }) => bar > project.lengthBars)) {
    return fail(`The song is ${project.lengthBars} bars long, so a curve can't go past that.`);
  }
  const isVolume = target === volumeTargetOf(channel);
  const spec = getAutomationTargetSpec(target);
  const built = curve.setting === "knob" ? findBuiltKnob(channel, curve) : undefined;
  const knob = built?.ok ? built.value.knob : undefined;
  const [min, max] = knob ? [knob.min, knob.max] : isVolume ? [TRACK_VOLUME_MIN_DB, Math.floor(linearTrackVolumeToDb(spec.max))] : [spec.min, spec.max];
  if (curve.points.some(({ value }) => value < min || value > max)) {
    return fail(`${knob?.name ?? curve.setting} goes from ${min} to ${max}.`);
  }
  const drawn = drawAutomationPoints(
    automation,
    target,
    curve.points.map(({ bar, value }) => ({
      beat: barsToBeats(bar, project.timeSignature),
      value: knob ? recipeKnobPosition(knob, value) : isVolume ? trackVolumeDbToLinear(value) : value,
    })),
  );
  return drawn.changed
    ? { ok: true, value: drawn.automation }
    : fail(`A curve can have ${MAX_AUTOMATION_POINTS_PER_LANE} points at most.`);
}

/** Where the curves bend. For one that is taken away, that is where it did. */
function bendsOf(project: Project, curves: readonly AutomationCurve[]): number[] {
  return curves.flatMap((curve) => {
    if (curve.points) return curve.points.map(({ bar }) => bar);
    const channel = findAutomationChannel(project, curve.trackId);
    const target = channel && findTarget(channel, curve);
    const lane = target?.ok ? getAutomationLane(channel!.automation, target.value) : undefined;
    return (lane?.points ?? []).map(({ beat }) => beatsToBars(beat, project.timeSignature));
  });
}

/** All or nothing, and one undo step. Then listens to what it did. */
export async function runAutomateTracks(
  { curves }: AgentToolInput<"automateTracks">,
  deps: ChatToolDeps,
): Promise<Record<string, unknown>> {
  const before = deps.getStore().committed;
  let project = before;
  const patches: ProjectPatch[] = [];
  for (const curve of curves) {
    const channel = findAutomationChannel(project, curve.trackId);
    const result = channel
      ? changeAutomation(project, channel, curve)
      : fail(`Track not found: ${curve.trackId}. Shared effects have no automation.`);
    if (!result.ok) return fail(`Nothing changed. ${result.error}`);
    const patch: ProjectPatch = {
      type: "setChannelMix",
      channelId: curve.trackId,
      mix: { automation: result.value },
    };
    patches.push(patch);
    project = applyPatches(project, [patch]);
  }
  deps.dispatch({ type: "COMMIT_PATCHES", patches });
  return {
    ok: true,
    tracks: mixOfChannels(project, curves),
    sound: await hearMixChange(
      before,
      project,
      curves.map(({ trackId }) => trackId),
      barsAroundPoints(project, bendsOf(before, curves)),
    ),
    note: "Changed the automation (undoable).",
  };
}
