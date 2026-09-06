import { z } from "zod";

export const MAX_AGENT_ID_LENGTH = 128;
export const MAX_AGENT_NAME_LENGTH = 200;
export const MAX_AGENT_SECTION_NAME_LENGTH = MAX_AGENT_NAME_LENGTH;
export const MAX_AGENT_BEAT = 1_000_000;
export const MAX_AGENT_NOTE_DURATION = 65_536;
export const MAX_CONTEXT_TRACKS = 64;
export const MAX_SELECTED_TRACK_IDS = 32;
export const MAX_CONTEXT_REFS = 64;
export const MAX_MIDI_EXCERPT_NOTES = 128;
export const MAX_OVERVIEW_SELECTION_TRACK_IDS = 64;
export const MAX_OVERVIEW_SELECTION_CLIP_IDS = 64;
export const MAX_OVERVIEW_SELECTION_NOTE_IDS = 256;

export const boundedIdSchema = z.string().min(1).max(MAX_AGENT_ID_LENGTH);
export const boundedNameSchema = z.string().min(1).max(MAX_AGENT_NAME_LENGTH);
export const boundedSectionNameSchema = z.string().min(1).max(MAX_AGENT_SECTION_NAME_LENGTH);
export const boundedPromptSchema = z.string().min(1).max(2000);

export const finiteBeatSchema = z.number().finite().min(0).max(MAX_AGENT_BEAT);

export const barRangeObjectSchema = z
  .object({
    startBar: z.number().int().min(0),
    endBar: z.number().int().min(1),
  })
  .strict();

export const barRangeSchema = barRangeObjectSchema.refine(
  (value) => value.endBar > value.startBar,
  { message: "endBar must exceed startBar" },
);

export const beatSpanSchema = z
  .object({
    startBeat: finiteBeatSchema,
    endBeat: finiteBeatSchema,
  })
  .strict()
  .refine((value) => value.endBeat >= value.startBeat, {
    message: "endBeat must be >= startBeat",
  });

/** Clip timeline spans must have positive duration. */
export const clipBeatSpanSchema = beatSpanSchema.refine(
  (value) => value.endBeat > value.startBeat,
  { message: "clip endBeat must exceed startBeat" },
);

export const midiExcerptNoteSchema = z
  .object({
    pitch: z.number().int().min(0).max(127),
    startBeat: finiteBeatSchema,
    durationBeats: z.number().finite().min(0).max(MAX_AGENT_NOTE_DURATION),
    velocity: z.number().int().min(1).max(127),
  })
  .strict();

export function isValidBarRange(value: { startBar: number; endBar: number }): boolean {
  return (
    Number.isInteger(value.startBar) &&
    Number.isInteger(value.endBar) &&
    value.startBar >= 0 &&
    value.endBar >= 1 &&
    value.endBar > value.startBar
  );
}

export function isValidBeatSpan(startBeat: number, endBeat: number): boolean {
  return (
    Number.isFinite(startBeat) &&
    Number.isFinite(endBeat) &&
    startBeat >= 0 &&
    endBeat >= startBeat &&
    startBeat <= MAX_AGENT_BEAT &&
    endBeat <= MAX_AGENT_BEAT
  );
}

export function isValidClipBeatSpan(startBeat: number, endBeat: number): boolean {
  return isValidBeatSpan(startBeat, endBeat) && endBeat > startBeat;
}
