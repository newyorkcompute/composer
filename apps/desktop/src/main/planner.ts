import { createOpenAI } from "@ai-sdk/openai";
import { generateText, Output } from "ai";
import { formatMidiExcerptForPrompt } from "@composer/desktop/shared/composer-midi-excerpt-format";
import {
  composerModelPlanSchema,
  composerPlanSchema,
  type ComposerPlan,
  type ComposerProjectContext,
} from "@composer/desktop/shared/composer-planner-schema";

const DEFAULT_OPENAI_MODEL = "gpt-5.4-mini";

const SYSTEM_PROMPT = `You are Composer, an intent planner for a desktop MIDI DAW assistant.

Your job is to choose exactly one deterministic generation tool and write a short user-facing reply. You never edit audio directly, never claim to have modified waveforms, and never request or process raw audio.

Rules:
- Operate only within the provided bar range and selected tracks when a selection exists.
- Preserve existing selected MIDI material; prefer continuation or complementary layers over destructive rewrites.
- Always plan for a non-destructive preview the user can apply or reject.
- Pick the single best tool from the allowed list for the user's prompt.
- Return a stable integer seed (0–2147483647) so repeated previews can be reproduced.
- Keep replies concise, specific, and honest about generating a preview (not final audio editing).

Allowed tools:
- generateChords: diatonic chord pads or stabs
- generateBass: root-focused bass grooves
- generateDrums: drum patterns (four-on-the-floor, breakbeat, etc.)
- generateMelodyContinuation: extend or continue existing melodic material, or write a new lead that fits the bass/chords in scope
- generateDropPack: multi-track drop variations with several preview takes

Always return melodyDirection. For generateMelodyContinuation, return all five fields:
- relationship: followBass | complementBass | independent (prompts like "goes with the bass" should prefer complementBass or followBass, not independent)
- density: sparse | medium | dense
- contour: arch | wave | descending | ascending | mixed
- register: low | mid | high
- rhythmicFeel: straight | syncopated
Derive these from the user wording and the MIDI excerpt. Return melodyDirection as null for every other tool.`;

function getOpenAIProvider() {
  const apiKey = process.env.OPENAI_API_KEY?.trim();
  if (!apiKey) {
    return null;
  }

  const baseURL = process.env.OPENAI_BASE_URL?.trim();
  return createOpenAI({
    apiKey,
    ...(baseURL ? { baseURL } : {}),
  });
}

function getModelId(): string {
  return process.env.OPENAI_MODEL?.trim() || DEFAULT_OPENAI_MODEL;
}

function formatContext(context: ComposerProjectContext): string {
  const scope = context.barRange
    ? `bars ${context.barRange.startBar + 1}–${context.barRange.endBar} (0-based start ${context.barRange.startBar})`
    : "full project length";
  const selectedTracks =
    context.selectedTrackIds.length > 0
      ? context.selectedTrackIds
          .map((id) => context.tracks.find((t) => t.id === id)?.name ?? id)
          .join(", ")
      : "none";
  const trackLines = context.tracks
    .map((t) => `- ${t.name} (${t.kind}, ${t.clipCount} clips, id=${t.id})`)
    .join("\n");

  return [
    `Project: ${context.name}`,
    `Tempo: ${context.tempo} BPM`,
    `Key/scale: ${context.key} ${context.scale}`,
    `Scope: ${scope}`,
    `Selected tracks: ${selectedTracks}`,
    "Tracks:",
    trackLines,
    formatMidiExcerptForPrompt(context.midiExcerpt),
  ].join("\n");
}

export class PlannerNotConfiguredError extends Error {
  constructor() {
    super("OPENAI_API_KEY is not configured");
    this.name = "PlannerNotConfiguredError";
  }
}

export async function planComposerIntent(
  prompt: string,
  context: ComposerProjectContext,
): Promise<ComposerPlan> {
  const provider = getOpenAIProvider();
  if (!provider) {
    throw new PlannerNotConfiguredError();
  }

  const modelId = getModelId();

  const { output } = await generateText({
    model: provider(modelId),
    system: SYSTEM_PROMPT,
    prompt: `User prompt:\n${prompt}\n\nProject context:\n${formatContext(context)}`,
    output: Output.object({
      name: "ComposerIntentPlan",
      description: "Structured intent for a deterministic MIDI preview tool",
      schema: composerModelPlanSchema,
    }),
  });

  const parsed = composerModelPlanSchema.safeParse(output);
  if (!parsed.success) {
    throw new Error("Model returned an invalid intent plan");
  }

  return composerPlanSchema.parse({
    tool: parsed.data.tool,
    reply: parsed.data.reply,
    seed: parsed.data.seed,
    ...(parsed.data.melodyDirection
      ? { melodyDirection: parsed.data.melodyDirection }
      : {}),
  });
}
