import { musicLayerPromptSchema } from "./music-layer-schema";
import {
  LYRIA_MUSIC_PROVIDER_CAPABILITIES,
  LYRIA_SONG_MIN_MS,
} from "./music-provider";
import { z } from "zod";

import { MAX_COMPOSITION_PLAN_GENERATION_CHUNK_TEXT_LENGTH } from "./music-generation-schema";
import { NOTE_NAMES } from "./music-theory";
import {
  barRangeSchema,
  melodyDirectionSchema,
} from "./composer-planner-schema";

/**
 * Shared tool contract for the Composer chat agent.
 *
 * The main process declares these tools on `streamText` WITHOUT `execute`
 * so the model can call them; the renderer executes each call against the
 * project store (client-side tool pattern) and returns the result.
 */

const seedSchema = z
  .number()
  .int()
  .min(0)
  .max(2_147_483_647)
  .optional()
  .describe("Stable seed so repeated previews are reproducible.");

const optionalBarRange = barRangeSchema
  .optional()
  .describe(
    "Bar range to operate on (0-based startBar, exclusive endBar). Defaults to the user's timeline selection.",
  );

const MIDI_ONLY =
  "Only for when the user wants MIDI. For a sound or a part in general, make audio.";

const newTakeOfClipId = z
  .string()
  .min(1)
  .optional()
  .describe(
    "Only for another version of an audio clip that is already in the project. The result becomes that clip's next take, in the same place. Leave it out for anything new, also when the user turned down a MIDI preview.",
  );

const optionalTrackId = z
  .string()
  .optional()
  .describe("Target track id from the project overview. Omit to auto-pick.");

export const editNotesOpSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("delete") }),
  z.object({
    type: z.literal("setVelocity"),
    velocity: z.number().int().min(1).max(127),
  }),
  z.object({
    type: z.literal("scaleVelocity"),
    factor: z.number().min(0).max(4),
  }),
  z.object({
    type: z.literal("transpose"),
    semitones: z.number().int().min(-48).max(48),
  }),
  z.object({
    type: z.literal("quantize"),
    snapBeats: z.number().positive().optional(),
  }),
  z.object({
    type: z.literal("shorten"),
    endBeat: z
      .number()
      .describe("Absolute timeline beat to trim note ends to."),
  }),
]);

export type EditNotesOp = z.infer<typeof editNotesOpSchema>;

export const AGENT_TOOL_DEFINITIONS = {
  getProjectOverview: {
    description:
      "Read the current project: tempo, key/scale, length, tracks (ids, kinds, clips), sections, and the user's current selection. Call this before editing when you need ids or an up-to-date picture.",
    inputSchema: z.object({}),
  },
  getMidiNotes: {
    description:
      "Read a compact MIDI excerpt (notes per track) for a bar range. Use it to understand existing musical material before generating complementary parts. Pass clipId and/or trackId to focus on one MIDI clip. Results include scopeFingerprint (selection staleness—refresh after selection changes) and queryFingerprint (this call's explicit barRange/clipId/trackId filters). truncated is true when notesTruncated or tracksTruncated.",
    inputSchema: z.object({
      barRange: optionalBarRange,
      clipId: z
        .string()
        .min(1)
        .max(128)
        .optional()
        .describe("MIDI clip id to read. Must exist and be on a MIDI track."),
      trackId: z
        .string()
        .min(1)
        .max(128)
        .optional()
        .describe("MIDI track id to read. Must exist and be a MIDI track."),
    }),
  },
  analyzeAudio: {
    description:
      "Analyze a selected audio clip or explicit clipId with optional barRange. Returns compact structured DSP summary (levels, silence, tempo/key estimates with confidence, spectral character, landmarks). No provider credits. Call before audio-aware edits or alignment; treat estimates as non-ground-truth.",
    inputSchema: z.object({
      clipId: z
        .string()
        .min(1)
        .optional()
        .describe("Audio clip id. Defaults to the sole selected audio clip."),
      barRange: optionalBarRange,
    }),
  },
  editNotes: {
    description:
      "Edit MIDI notes in a clip (velocity, transpose, quantize, delete, shorten) as a non-destructive preview the user can apply or reject. Defaults to the selected MIDI clip, timeline bar range, and selected notes when present. Pass trackId to disambiguate when multiple clips overlap the bar range. When a midiClip context ref or scopeBarRange is attached, treat them as authoritative: pass explicit clipId and barRange to editNotes (they override piano-roll selection). Never edit preview-only clips before Apply.",
    inputSchema: z.object({
      clipId: z
        .string()
        .min(1)
        .optional()
        .describe("MIDI clip id. Defaults to the single selected MIDI clip."),
      trackId: z
        .string()
        .min(1)
        .max(128)
        .optional()
        .describe(
          "MIDI track id to disambiguate clip resolution. clipId must belong to this track when both are set.",
        ),
      barRange: optionalBarRange,
      noteIds: z
        .array(z.string().min(1))
        .optional()
        .describe(
          "Note ids to edit. Defaults to the piano-roll note selection when non-empty.",
        ),
      pitchMin: z
        .number()
        .int()
        .min(0)
        .max(127)
        .optional()
        .describe("Inclusive minimum MIDI pitch filter."),
      pitchMax: z
        .number()
        .int()
        .min(0)
        .max(127)
        .optional()
        .describe("Inclusive maximum MIDI pitch filter."),
      ops: z
        .array(editNotesOpSchema)
        .min(1)
        .describe("Ordered note operations to apply to the resolved targets."),
    }),
  },
  generateMidiChords: {
    description:
      `${MIDI_ONLY} Generate a diatonic chord MIDI clip as a non-destructive preview the user can apply or reject. Returns affectedClips and followUpScope for the current call only—after Apply, use editNotes on the selected clip without re-briefing.`,
    inputSchema: z.object({
      barRange: optionalBarRange,
      trackId: optionalTrackId,
      seed: seedSchema,
    }),
  },
  generateMidiBass: {
    description:
      `${MIDI_ONLY} Generate a root-focused bass groove MIDI clip as a non-destructive preview. Returns affectedClips and followUpScope for the current call only—after Apply, use editNotes on the selected clip without re-briefing.`,
    inputSchema: z.object({
      barRange: optionalBarRange,
      trackId: optionalTrackId,
      seed: seedSchema,
    }),
  },
  generateMidiDrums: {
    description:
      `${MIDI_ONLY} Generate a drum pattern MIDI clip (four-on-the-floor or breakbeat) as a non-destructive preview. Returns affectedClips and followUpScope for the current call only—after Apply, refine with editNotes (e.g. quieter hats) without re-briefing.`,
    inputSchema: z.object({
      barRange: optionalBarRange,
      trackId: optionalTrackId,
      seed: seedSchema,
      style: z.enum(["fourOnFloor", "breakbeat"]).optional(),
    }),
  },
  generateMidiMelody: {
    description:
      `${MIDI_ONLY} Extend or write a MIDI lead melody that fits the existing bass/chords in scope, as a non-destructive preview. Provide melodyDirection derived from the user's wording. Returns affectedClips and followUpScope for the current call only—after Apply, use editNotes without re-briefing.`,
    inputSchema: z.object({
      barRange: optionalBarRange,
      trackId: optionalTrackId,
      seed: seedSchema,
      melodyDirection: melodyDirectionSchema.optional(),
    }),
  },
  generateMidiDropPack: {
    description:
      "Generate a multi-track drop (drums + bass + chords) with several alternative preview takes the user can switch between. Returns affectedClips (up to 3) and followUpScope for the active take only—after Apply, refine individual layers with editNotes.",
    inputSchema: z.object({
      barRange: optionalBarRange,
      seed: seedSchema,
    }),
  },
  generateAudio: {
    description:
      "Generate an audio layer with the active music provider and place it on the timeline with Undo for standalone generation. Describe genre, instrumentation, mood, and energy in the prompt; the project tempo/key are appended automatically. A bar range can be up to 30 seconds with ElevenLabs or 5 minutes with Google Lyria. Takes roughly 15-60 seconds, or longer for a full song. Results include structured alignment (signed drift, defaultMode, beatDetection, autoSelectedStretch). High-confidence local beat analysis matching project tempo may auto-select stretch as the default alignment. Report autoSelectedStretch accurately.",
    inputSchema: z.object({
      prompt: z
        .string()
        .min(1)
        .max(1600)
        .describe("Musical description of the layer or song to generate."),
      barRange: optionalBarRange,
      songLengthSeconds: z
        .number()
        .int()
        .min(LYRIA_SONG_MIN_MS / 1000)
        .max(LYRIA_MUSIC_PROVIDER_CAPABILITIES.duration.maxMs / 1000)
        .optional()
        .describe(
          "Google Lyria only. Set this when the user asks for a full song rather than a layer for a bar range. The song starts at barRange.startBar or the selection, keeps its whole length, and the project grows to fit it.",
        ),
      trackId: optionalTrackId,
      newTakeOfClipId,
      vocals: z
        .boolean()
        .optional()
        .describe("True to allow vocals. Defaults to instrumental."),
    }),
  },
  draftCompositionPlan: {
    description:
      "Draft an ElevenLabs composition plan (ordered song sections with styles, lyrics, and durations) from a prompt. ElevenLabs only. Free to call. Use for multi-section songs; review/edit the returned chunks, discuss with the user, then generate with generateAudioFromPlan.",
    inputSchema: z.object({
      prompt: z
        .string()
        .min(1)
        .max(2000)
        .describe("Description of the full song or multi-section piece."),
      lengthBars: z
        .number()
        .int()
        .min(1)
        .max(1024)
        .optional()
        .describe(
          "Total length in bars; converted to milliseconds using the project tempo. Defaults to the selection or 32 bars.",
        ),
    }),
  },
  generateAudioFromPlan: {
    description:
      "Generate audio from an ElevenLabs composition plan (from draftCompositionPlan, optionally edited) and place it on the timeline with Undo for standalone generation. ElevenLabs only. Vocals vs instrumental is controlled by section text and styles in the plan—not a separate flag. When syncSections is enabled (default), matching timeline sections are added with the clip. Supports up to 10 minutes. Results include structured alignment (signed drift, defaultMode, beatDetection, autoSelectedStretch). High-confidence local beat analysis matching project tempo may auto-select stretch as the default alignment. Report autoSelectedStretch accurately.",
    inputSchema: z.object({
      compositionPlan: z.object({
        chunks: z
          .array(
            z.object({
              text: z
                .string()
                .max(MAX_COMPOSITION_PLAN_GENERATION_CHUNK_TEXT_LENGTH)
                .describe(
                  "Section label in [brackets], optional lyric lines, and short inline cues in {braces}.",
                ),
              durationMs: z.number().int().min(3000).max(120000),
              positiveStyles: z.array(z.string().max(200)).max(50),
              negativeStyles: z.array(z.string().max(200)).max(50).default([]),
              contextAdherence: z.enum(["low", "medium", "high"]).optional(),
            }),
          )
          .min(1)
          .max(30),
      }),
      startBar: z
        .number()
        .int()
        .min(0)
        .optional()
        .describe("Bar to place the audio at. Defaults to the selection start or bar 0."),
      trackId: optionalTrackId,
      syncSections: z
        .boolean()
        .optional()
        .describe(
          "When true (default), add timeline sections matching the plan chunks with the clip.",
        ),
    }),
  },
  inpaintAudioSelection: {
    description:
      "Regenerate the selected bar range inside one audio clip using the active music provider while preserving surrounding audio. The result is a new take of that clip, and every earlier take is kept. Operates on the selected audio clip and timeline bar range. Requires confirmUploadCost:true before uploading clips that lack a stored provider song ID (including imported or recorded audio). Never silently falls back to text-only generation.",
    inputSchema: z.object({
      clipId: optionalTrackId.describe(
        "Audio clip to inpaint. Defaults to the sole selected audio clip.",
      ),
      barRange: optionalBarRange,
      prompt: z
        .string()
        .min(1)
        .max(2000)
        .describe("Describe how the selected range should change."),
      positiveStyles: z.array(z.string().max(200)).max(50).default([]),
      negativeStyles: z.array(z.string().max(200)).max(50).default([]),
      contextAdherence: z.enum(["low", "medium", "high"]).optional(),
      confirmUploadCost: z
        .boolean()
        .optional()
        .describe(
          "Must be true before uploading source audio when no provider song ID is stored.",
        ),
    }),
  },
  generateAudioWithReference: {
    description:
      "Generate a new audio layer conditioned on a selected owned clip or short range using the active music provider. The source clip stays unchanged; output is a separate undoable audio clip. Requires confirmUploadCost:true before uploading clips without a stored provider song ID. Never silently falls back to text-only generation.",
    inputSchema: z.object({
      clipId: optionalTrackId.describe(
        "Source audio clip for conditioning. Defaults to the attached reference target, then the sole selected audio clip.",
      ),
      barRange: optionalBarRange.describe(
        "Timeline bar range mapped to the source reference. Defaults to the attached reference target or selection.",
      ),
      outputBarRange: optionalBarRange.describe(
        "Where to place the generated clip. Defaults to the reference bar range.",
      ),
      trackId: optionalTrackId.describe(
        "Audio track for the generated clip. Defaults to a selected audio track or creates one.",
      ),
      prompt: z
        .string()
        .min(1)
        .max(2000)
        .describe("Describe what the new layer should sound like."),
      positiveStyles: z.array(z.string().max(200)).max(50).default([]),
      negativeStyles: z.array(z.string().max(200)).max(50).default([]),
      contextAdherence: z.enum(["low", "medium", "high"]).optional(),
      conditionStrength: z
        .enum(["low", "medium", "high", "xhigh"])
        .optional()
        .describe(
          "How closely the output follows the reference groove and palette. Defaults to medium.",
        ),
      vocals: z
        .boolean()
        .optional()
        .describe(
          "Google Lyria only. True to allow vocals. Defaults to instrumental.",
        ),
      confirmUploadCost: z
        .boolean()
        .optional()
        .describe(
          "Must be true before uploading source audio when no provider song ID is stored.",
        ),
    }),
  },
  addLayer: {
    description:
      "Google Lyria only. Write one new instrumental part that fits what is already playing in the selected bars, such as a bassline, pad or drums, and put it on its own new track. Lyria hears a mix of those bars. The user's audio is never changed. Makes two paid requests, so call it without confirmUploadCost first to get the message to show the user.",
    inputSchema: z.object({
      prompt: musicLayerPromptSchema.shape.description.describe(
        "The new part, starting with an article: its instrument, character and rhythm. For example: a warm, round, syncopated analog bassline.",
      ),
      part: musicLayerPromptSchema.shape.part.describe(
        "The short name of the new part, for example: synth bass.",
      ),
      otherParts: musicLayerPromptSchema.shape.otherParts.describe(
        "What is already playing in those bars and must be left out of the new track, for example: the drums and the plucked synth. Take it from the project's tracks.",
      ),
      barRange: optionalBarRange,
      newTakeOfClipId,
      confirmUploadCost: z
        .boolean()
        .optional()
        .describe("True only after the user agreed to the upload and cost."),
    }),
  },
  switchTake: {
    description:
      "Play another take of an audio clip, in the same place. Free. Use it to go back to an earlier version, also before changing that version with inpaintAudioSelection.",
    inputSchema: z.object({
      clipId: z
        .string()
        .min(1)
        .optional()
        .describe("Defaults to the sole selected audio clip."),
      takeNumber: z.number().int().min(1).describe("The first take is 1."),
    }),
  },
  separateAudioStems: {
    description:
      "Separate one selected audio clip into provider-returned stems on new tracks using ElevenLabs stem separation. ElevenLabs only. Requires confirmCost:true before any upload or paid API call. Never silently falls back.",
    inputSchema: z.object({
      clipId: optionalTrackId.describe(
        "Audio clip to separate. Defaults to the sole selected audio clip.",
      ),
      confirmCost: z
        .boolean()
        .optional()
        .describe("Must be true before starting paid stem separation."),
    }),
  },
  createTrack: {
    description:
      "Create a new empty MIDI or audio track. Applied immediately (undoable). Use before MIDI generation when the project lacks a suitable track, or to set up song scaffolding (e.g. Drums, Bass, Chords, Lead).",
    inputSchema: z.object({
      kind: z.enum(["midi", "audio"]),
      name: z.string().min(1).max(120).describe("Track name, e.g. 'Drums'."),
    }),
  },
  repeatClips: {
    description:
      "Place consecutive copies of clip(s) end-to-end on the same track(s). Use for loop/repeat requests (e.g. repeat this clip 4 times). Applied immediately (undoable).",
    inputSchema: z.object({
      clipIds: z
        .array(z.string().min(1))
        .optional()
        .describe("Clip ids to repeat. Defaults to the current clip selection."),
      count: z
        .number()
        .int()
        .min(2)
        .max(32)
        .describe(
          "Total consecutive instances desired (original counts as 1). count=4 keeps the original and adds 3 copies after it.",
        ),
    }),
  },
  moveClips: {
    description:
      "Move selected clips along the timeline by a bar offset. Applied immediately (undoable).",
    inputSchema: z.object({
      clipIds: z
        .array(z.string().min(1))
        .optional()
        .describe("Clip ids to move. Defaults to the current clip selection."),
      deltaBars: z
        .number()
        .describe("Bars to move (negative moves earlier). Fractional bars are allowed."),
    }),
  },
  deleteClips: {
    description:
      "Delete arrangement clips by id. Skips locked clips. Applied immediately (undoable).",
    inputSchema: z.object({
      clipIds: z
        .array(z.string().min(1))
        .optional()
        .describe("Clip ids to delete. Defaults to the current clip selection."),
    }),
  },
  renameClip: {
    description: "Rename a single arrangement clip. Applied immediately (undoable).",
    inputSchema: z.object({
      clipId: z.string().min(1),
      name: z.string().min(1).max(120),
    }),
  },
  splitClips: {
    description:
      "Split clip(s) at a bar line or beat. Each clip crossing the split point becomes two adjacent clips. Skips locked clips. Applied immediately (undoable).",
    inputSchema: z
      .object({
        clipIds: z
          .array(z.string().min(1))
          .optional()
          .describe("Clip ids to split. Defaults to the current clip selection."),
        atBar: z
          .number()
          .optional()
          .describe(
            "0-based bar index where the split occurs at the start of that bar (bar 1 in the UI is 0). Fractional values split mid-bar.",
          ),
        atBeat: z
          .number()
          .optional()
          .describe("Absolute timeline beat for the split. If both atBar and atBeat are set, atBeat wins."),
      })
      .refine((value) => value.atBar !== undefined || value.atBeat !== undefined, {
        message: "Provide atBar or atBeat for the split position.",
      }),
  },
  trimClip: {
    description:
      "Trim a single clip to new absolute timeline bounds. Applied immediately (undoable).",
    inputSchema: z
      .object({
        clipId: z.string().min(1),
        startBar: z
          .number()
          .optional()
          .describe("0-based absolute start bar (bar 1 in the UI is 0)."),
        endBar: z
          .number()
          .optional()
          .describe("0-based absolute end bar, exclusive (same as sections)."),
        startBeat: z.number().optional().describe("Absolute timeline start beat."),
        durationBeats: z
          .number()
          .positive()
          .optional()
          .describe("Resulting clip length in beats."),
      })
      .refine(
        (value) =>
          (value.startBar !== undefined && value.endBar !== undefined) ||
          (value.startBeat !== undefined && value.durationBeats !== undefined),
        {
          message:
            "Provide startBar and endBar (0-based, end exclusive) or startBeat and durationBeats.",
        },
      ),
  },
  moveClipsToTrack: {
    description:
      "Move clip(s) to another track of the same kind (MIDI→MIDI, audio→audio). Preserves timeline position. Applied immediately (undoable).",
    inputSchema: z.object({
      clipIds: z
        .array(z.string().min(1))
        .optional()
        .describe("Clip ids to move. Defaults to the current clip selection."),
      trackId: z.string().min(1).describe("Destination track id from getProjectOverview."),
    }),
  },
  setTrackMute: {
    description: "Mute or unmute a track. Applied immediately (undoable).",
    inputSchema: z.object({
      trackId: optionalTrackId.describe(
        "Track id. Defaults to the first selected track.",
      ),
      mute: z.boolean(),
    }),
  },
  setTrackSolo: {
    description: "Solo or unsolo a track. Applied immediately (undoable).",
    inputSchema: z.object({
      trackId: optionalTrackId.describe(
        "Track id. Defaults to the first selected track.",
      ),
      solo: z.boolean(),
    }),
  },
  addSection: {
    description:
      "Add a named arrangement section (e.g. Intro, Verse, Drop) spanning a bar range. Applied immediately (undoable).",
    inputSchema: z.object({
      name: z.string().min(1).max(64),
      startBar: z.number().int().min(0),
      endBar: z.number().int().min(1),
      color: z.string().optional(),
    }),
  },
  updateSection: {
    description: "Rename or move an existing section. Applied immediately (undoable).",
    inputSchema: z.object({
      sectionId: z.string().min(1),
      name: z.string().min(1).max(64).optional(),
      startBar: z.number().int().min(0).optional(),
      endBar: z.number().int().min(1).optional(),
    }),
  },
  removeSection: {
    description: "Remove a section by id. Applied immediately (undoable).",
    inputSchema: z.object({ sectionId: z.string().min(1) }),
  },
  setTempo: {
    description: "Set the project tempo in BPM (20-300). Applied immediately (undoable).",
    inputSchema: z.object({ tempo: z.number().min(20).max(300) }),
  },
  setKey: {
    description: "Set the project key. Applied immediately (undoable).",
    inputSchema: z.object({ key: z.enum(NOTE_NAMES) }),
  },
  setScale: {
    description: "Set the project scale. Applied immediately (undoable).",
    inputSchema: z.object({
      scale: z.enum([
        "major",
        "naturalMinor",
        "dorian",
        "mixolydian",
        "phrygian",
        "lydian",
        "locrian",
        "harmonicMinor",
        "melodicMinor",
      ]),
    }),
  },
} as const;

export type AgentToolCallName = keyof typeof AGENT_TOOL_DEFINITIONS;

export const AGENT_TOOL_NAMES = Object.keys(
  AGENT_TOOL_DEFINITIONS,
) as AgentToolCallName[];

export function isAgentToolName(name: string): name is AgentToolCallName {
  return name in AGENT_TOOL_DEFINITIONS;
}
