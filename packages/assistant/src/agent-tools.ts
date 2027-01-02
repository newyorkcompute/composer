import { ACE_MUSIC_MIN_MS } from "@composer/ai-music/ace-music-limits";
import { musicLayerPromptSchema, musicLayerVoiceSchema } from "@composer/ai-music/music-layer-schema";
import { TIME_SIGNATURE_LABELS } from "@composer/song/time-signature";
import {
  MAX_PROMPT_MUSIC_LENGTH_MS,
} from "@composer/ai-music/music-provider";
import { z } from "zod";

import { MAX_COMPOSITION_PLAN_GENERATION_CHUNK_TEXT_LENGTH } from "@composer/song/composition-plan";
import { musicLyricsSchema } from "@composer/ai-music/music-generation-schema";
import { boundedNameSchema, MAX_AGENT_NAME_LENGTH } from "./agent-bounds";
import { MAX_GENERATION_PROMPT_LENGTH } from "@composer/song/music-generation-provenance";
import { MAX_PROJECT_TRACKS } from "@composer/song/project-file";
import { INSTRUMENT_IDS } from "@composer/song/instrument-ids";
import { NOTE_NAMES, SCALE_NAMES } from "@composer/song/music-theory";
import { PALETTE } from "@composer/song/palette";
import type { SectionColor } from "@composer/song/section-edits";
import { MAX_TRACK_NAME_LENGTH } from "@composer/song/helpers";
import {
  ARPEGGIO_DIRECTIONS,
  ARPEGGIO_SPEEDS,
  MAX_ARPEGGIO_OCTAVES,
  STRUM_DIRECTIONS,
} from "@composer/song/chord-edit";
import { MAX_RECIPE_KNOBS } from "@composer/song/recipes";
import { MASTER_CHANNEL_ID } from "@composer/song/mix-channels";
import { AUTOMATABLE_INSERT_SETTINGS } from "@composer/song/automation-targets";
import {
  insertParamsSchema,
  MAX_TRACK_INSERTS,
  TRACK_INSERT_TYPES,
} from "@composer/song/track-inserts";
import { EFFECT_RECIPE_GUIDE, effectRecipeInputSchema } from "./effect-recipe-input";
import {
  barRangeSchema,
} from "./project-context-schema";

/**
 * Shared tool contract for the Composer chat agent.
 *
 * The main process declares these tools on `streamText` WITHOUT `execute`
 * so the model can call them; the renderer executes each call against the
 * project store (client-side tool pattern) and returns the result.
 */

const optionalBarRange = barRangeSchema
  .optional()
  .describe(
    "Bar range to operate on (0-based startBar, exclusive endBar). Defaults to the user's timeline selection.",
  );

const BARS_RULE =
  "Go by the user's words first, then by the bars they selected, and otherwise take the whole song, also when only a clip is selected.";
/** Required, so that an old selection never decides by itself where something goes. */
const chosenBarRange = barRangeSchema.describe(
  `The bars it is for (0-based startBar, exclusive endBar). ${BARS_RULE}`,
);
const newPartBarRange = chosenBarRange.describe(
  `The bars it is for (0-based startBar, exclusive endBar). ${BARS_RULE} With newTakeOfClipId, the bars of that clip.`,
);
const chosenStartBar = z
  .number()
  .int()
  .min(0)
  .describe(
    "0-based bar where it starts. Go by the user's words first, then by the bars they selected, and otherwise take the start of the song.",
  );

const CORRECTED_CHORDS = [
  "none",
  ...NOTE_NAMES,
  ...NOTE_NAMES.map((note) => `${note}m` as const),
] as const;

const MIDI_ONLY =
  "Only for when the user wants MIDI, or when audio that fits the song was blocked or would need an unwanted upload. For a sound or a part in general, make audio.";

const newTakeOfClipId = z
  .string()
  .min(1)
  .optional()
  .describe(
    "Only for another version of an audio clip that is already in the project. The result becomes that clip's next take, in the same place. Leave it out for anything new, also when the user turned down a MIDI part.",
  );

const partName = boundedNameSchema.describe(
  "Name of the new track and clip: what plays, in 1 to 3 words and at most 16 characters, for example: Upright bass. Leave out the genre, mood, tempo and key, unless another track already has that name. When it is sung, include the word vocal. For a full song, a short title.",
);

/** With its folders. The longest path that macOS has. */
const MAX_PRESET_NAME_LENGTH = 1024;
/** The engine passes on this many at once. */
const MAX_PLUGIN_CHANGES = 64;
const PLUGIN_NAME = "Exact name from the plugins in the project snapshot or getProjectOverview.";
/** The only one whose presets Composer can load. Other plugins keep theirs in other ways. */
export const PLUGIN_WITH_PRESETS = "Serum";
const pluginName = z.string().min(1).max(MAX_AGENT_NAME_LENGTH);

const optionalTrackId = z
  .string()
  .optional()
  .describe("Target track id from the project overview. Omit to auto-pick.");

const pluginTrackId = optionalTrackId.describe(
  `The track, group or shared effect with the plugin, or "${MASTER_CHANNEL_ID}" for the whole mix. Defaults to the first selected track.`,
);
const pluginEffectId = z
  .string()
  .min(1)
  .optional()
  .describe(
    "Id of an effect plugin from getProjectOverview. Without it, this is the plugin that plays the track, or else its only effect plugin.",
  );

const builtEffectTrackId = z
  .string()
  .min(1)
  .describe(`Id of a track or group from getProjectOverview, or "${MASTER_CHANNEL_ID}" for the whole mix. Shared effects can't have one.`);
const builtEffectId = z.string().min(1).describe('Id of an effect with the type "recipe" from getProjectOverview.');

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
  z
    .object({
      type: z.literal("arpeggiate"),
      direction: z.enum(ARPEGGIO_DIRECTIONS),
      speed: z.enum(ARPEGGIO_SPEEDS).describe("1/16 suits most songs. T is a triplet."),
      octaves: z
        .number()
        .int()
        .min(1)
        .max(MAX_ARPEGGIO_OCTAVES)
        .describe("1 stays within the chord, more repeats it higher up."),
    })
    .describe(
      "Plays the notes of each chord one after another for as long as the chord lasts. Replaces the notes, so their ids change.",
    ),
  z
    .object({
      type: z.literal("strum"),
      direction: z.enum(STRUM_DIRECTIONS).describe("up plays the lowest note first."),
      amount: z
        .number()
        .min(0)
        .max(1)
        .describe("0.3 is a natural strum, 1 is slow, 0 plays the notes together again."),
    })
    .describe("Starts the notes of each chord slightly one after another, like on a guitar."),
]);

export type EditNotesOp = z.infer<typeof editNotesOpSchema>;

const effectSwitch = {
  enabled: z
    .boolean()
    .optional()
    .describe("False turns the effect off. Changing any setting turns it on."),
  id: z
    .string()
    .min(1)
    .optional()
    .describe("Effect id from getProjectOverview. Only needed when the track has several of this type."),
  addAnother: z
    .literal(true)
    .optional()
    .describe("Adds a new effect of this type beside the one the track has. Leave out id."),
  position: z
    .number()
    .int()
    .min(1)
    .max(MAX_TRACK_INSERTS)
    .optional()
    .describe(
      "Where the effect goes in the chain. 1 is first, and the sound runs through them in order. A new effect goes last without it. On its own it only moves the effect.",
    ),
};

const sidechainTrackId = z.string().min(1).nullable().optional();

const sendAmount = z.number().min(0).max(1).describe("0 is none, 0.3 is a little, 1 is all.");

const trackMixChangeSchema = z
  .object({
    trackId: z
      .string()
      .min(1)
      .describe(
        `Id from getProjectOverview of a track, a group or a shared effect, or "${MASTER_CHANNEL_ID}" for the whole mix.`,
      ),
    changeVolumeDb: z
      .number()
      .min(-60)
      .max(60)
      .optional()
      .describe(
        "Louder or quieter by this many dB. 3 is clear, 6 is strong. Keeps volume automation in shape.",
      ),
    volumeDb: z
      .number()
      .min(-100)
      .max(6)
      .optional()
      .describe("Exact fader level instead of a change. 0 plays the audio at its own level; new tracks start at -1.4."),
    pan: z
      .number()
      .min(-1)
      .max(1)
      .optional()
      .describe("Tracks only. -1 is full left, 0 is center, 1 is full right."),
    eq: insertParamsSchema("eq")
      .partial()
      .extend(effectSwitch)
      .optional()
      .describe(
        "low and high are shelves, lowMid and highMid are bells. A higher Q is narrower.",
      ),
    compressor: insertParamsSchema("compressor")
      .partial()
      .extend({
        ...effectSwitch,
        sidechainTrackId: sidechainTrackId.describe(
          "Has it listen to that track instead of its own sound, so that this one ducks whenever that plays, also while that is muted. Null to stop. It then adds no loudness. For a clear duck to a kick, use thresholdDb -30, ratio 6, attackSeconds 0.005 and releaseSeconds 0.2: a longer release pumps more.",
        ),
      })
      .optional(),
    limiter: insertParamsSchema("limiter")
      .partial()
      .extend(effectSwitch)
      .optional()
      .describe(
        "Makes a sound louder without letting peaks pass ceilingDb. gainDb pushes it into the ceiling: 3 to 6 is moderate, more sounds squashed. The whole mix already ends with a limiter, so add one there only to make the song louder.",
      ),
    gate: insertParamsSchema("gate")
      .partial()
      .extend(effectSwitch)
      .optional()
      .describe(
        "Turns down what is quieter than thresholdDb, such as hiss, room sound or drum ringing between hits. floorDb is how far down: -60 is silent. Too high a threshold cuts off soft notes and words.",
      ),
    deesser: insertParamsSchema("deesser")
      .partial()
      .extend(effectSwitch)
      .optional()
      .describe(
        "Softens sharp S and T sounds in sung or spoken parts, and harsh cymbals. It turns down what is above frequencyHz while that is louder than thresholdDb, by at most rangeDb. Voices hiss between 5000 and 9000. A lower thresholdDb catches more, and a rangeDb above 12 makes people lisp.",
      ),
    reverb: insertParamsSchema("reverb")
      .partial()
      .extend(effectSwitch)
      .optional()
      .describe("wet is the amount: 0 is dry, 1 is only reverb. Shared effects are always at 1."),
    delay: insertParamsSchema("delay")
      .partial()
      .extend(effectSwitch)
      .optional()
      .describe("Echoes in time with the song: timeBeats 0.5 is an eighth note. wet is the amount."),
    filter: insertParamsSchema("filter")
      .partial()
      .extend(effectSwitch)
      .optional()
      .describe("Removes everything below lowCutHz and above highCutHz. 20 and 20000 are fully open."),
    distortion: insertParamsSchema("distortion")
      .partial()
      .extend(effectSwitch)
      .optional()
      .describe(
        "Hard, fuzzy drive for guitars, synths and drums. toneHz softens the harsh top: lower is darker. The loudness stays about the same whatever the drive.",
      ),
    saturator: insertParamsSchema("saturator")
      .partial()
      .extend(effectSwitch)
      .optional()
      .describe(
        "Gentle warmth and grit, for example to bring out a bass on small speakers. warmth rounds the sound more on one side, like a tube.",
      ),
    bitcrusher: insertParamsSchema("bitcrusher")
      .partial()
      .extend(effectSwitch)
      .optional()
      .describe(
        "Coarse, old digital sound, like early samplers and game consoles. Fewer bits are noisier, and a lower sampleRateHz is duller and more metallic. 12 bits is subtle, 4 is extreme.",
      ),
    chorus: insertParamsSchema("chorus")
      .partial()
      .extend(effectSwitch)
      .optional()
      .describe("Makes keys, guitars and voices wide and shimmering. rateHz 0.3 is slow, 2 is wobbly."),
    flanger: insertParamsSchema("flanger")
      .partial()
      .extend(effectSwitch)
      .optional()
      .describe("A jet-like sweep. More feedback rings more. wet 0.5 is the strongest effect."),
    phaser: insertParamsSchema("phaser")
      .partial()
      .extend(effectSwitch)
      .optional()
      .describe("A soft, swirling sweep for keys, guitars and pads. More feedback is sharper. wet 0.5 is the strongest effect."),
    tremolo: insertParamsSchema("tremolo")
      .partial()
      .extend(effectSwitch)
      .optional()
      .describe(
        "Turns the volume down and up. spread 1 moves the sound from side to side instead (auto-pan). For a pulse in time, set rateHz to tempo / 60 times the pulses in a beat.",
      ),
    utility: insertParamsSchema("utility")
      .partial()
      .extend(effectSwitch)
      .optional()
      .describe(
        "Plain gain and stereo. width 1 leaves the sound as it is, 0 is mono and 2 is twice as wide; it can only widen a sound that is already stereo. mono, flipLeft and flipRight are switches: 1 is on, 0 is off. Flip a side when two recordings of one sound get thin together. To make a track louder or quieter, change its volume instead, unless the level has to change before another effect.",
      ),
    plugin: z
      .object({
        name: pluginName.describe("Exact name from the effect plugins in the project snapshot or getProjectOverview."),
        ...effectSwitch,
        sidechainTrackId: sidechainTrackId.describe(
          "A track for it to listen to besides, such as the kick drum that makes it duck, also while that is muted. Null for none. getPluginSettings says whether it can.",
        ),
      })
      .optional()
      .describe(
        "One of the user's own effect plugins. A new one starts as its maker set it. Its knobs are changed with setPluginSettings and the id in the result.",
      ),
    removeEffects: z
      .array(z.string().min(1))
      .min(1)
      .max(MAX_TRACK_INSERTS)
      .optional()
      .describe(
        "Ids of effects to take off the track, with their automation. Use enabled: false to only switch one off.",
      ),
    sends: z
      .array(z.object({ effectId: z.string().min(1), amount: sendAmount }))
      .min(1)
      .optional()
      .describe("Tracks and groups only. How much goes into each named shared effect. Others stay as they are."),
  })
  .refine(
    ({ volumeDb, changeVolumeDb }) =>
      volumeDb === undefined || changeVolumeDb === undefined,
    { message: "Set volumeDb or changeVolumeDb, not both." },
  )
  .refine(
    (change) =>
      [...TRACK_INSERT_TYPES, "plugin" as const].every(
        (type) => !(change[type]?.addAnother && change[type].id !== undefined),
      ),
    { message: "Set id or addAnother, not both." },
  )
  .refine(({ trackId: _trackId, ...changes }) => Object.keys(changes).length > 0, {
    message: "Give at least one thing to change on the track.",
  });

export type TrackMixChange = z.infer<typeof trackMixChangeSchema>;

const automationCurveSchema = z
  .object({
    trackId: z.string().min(1).describe("Track or group id, or \"master\" for the whole mix. Shared effects have no automation. Only tracks have a pan."),
    setting: z
      .enum(["volume", "pan", "knob", ...AUTOMATABLE_INSERT_SETTINGS])
      .describe('"knob" is a knob of an effect from buildEffect. It needs effectId and knobId.'),
    knobId: z.string().min(1).max(32).optional(),
    effectId: z
      .string()
      .min(1)
      .optional()
      .describe("Effect id from getProjectOverview. Only needed when the track has several of this type."),
    points: z
      .array(
        z.object({
          bar: z.number().min(0).describe("0-based: bar 1 in the UI is 0. 4.5 is halfway through bar 5."),
          value: z.number().describe("In the unit of the setting in mixTracks, or of the knob. Volume is the fader level in dB."),
        }),
      )
      .min(1)
      .max(64)
      .optional()
      .describe("The new curve. It replaces what is between its first and last point and keeps the rest."),
    remove: z.literal(true).optional().describe("Takes the whole curve away instead."),
  })
  .refine(({ points, remove }) => (points === undefined) !== (remove === undefined), {
    message: "Give points or remove, not both.",
  });

export type AutomationCurve = z.infer<typeof automationCurveSchema>;

const MAX_SECTION_EDITS = 64;
const sectionName = z.string().trim().min(1).max(64);
const sectionStartBar = z.number().int().min(0).describe("0-based: bar 1 in the UI is 0.");
const sectionEndBar = z
  .number()
  .int()
  .min(1)
  .describe("Exclusive: bars 1 to 8 in the UI are startBar 0 and endBar 8.");
const arrangeTarget = {
  sectionId: z.string().min(1).optional().describe("A whole section. Use it instead of startBar and endBar."),
  startBar: sectionStartBar.optional(),
  endBar: sectionEndBar.optional(),
};
const barLine = z.number().int().min(0);

// Each type is the verb of the tool's description: Gemini called "insertEmptyBars" "insert", every
// time, although the schema named it.
const songArrangementSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("repeat"),
    ...arrangeTarget,
    copies: z.number().int().min(1).max(32).describe("How many copies to add. 1 makes it play twice."),
    toBar: barLine
      .optional()
      .describe("0-based bar line where the copies go. Leave out to put them right after the original."),
  }),
  z.object({
    type: z.literal("move"),
    ...arrangeTarget,
    toBar: barLine.describe("0-based bar line where it goes, counted before it is taken out of its old place."),
  }),
  z.object({ type: z.literal("delete"), ...arrangeTarget }),
  z.object({
    type: z.literal("insert"),
    atBar: barLine.describe("0-based. What starts here moves later."),
    bars: z.number().int().min(1).max(256),
  }),
]);

const clipLevelsSchema = z
  .object({
    clipId: z.string().min(1).describe("Audio clip id."),
    changeVolumeDb: z.number().min(-60).max(60).optional().describe("Louder or quieter by this many dB."),
    volumeDb: z
      .number()
      .min(-100)
      .max(6)
      .optional()
      .describe("Exact level instead of a change. 0 plays the audio as it is, and 6 is the loudest."),
    fadeInBars: z
      .number()
      .min(0)
      .optional()
      .describe("Length of the fade from silence at the clip's start. 0.25 is one beat in 4/4. 0 takes the fade away."),
    fadeOutBars: z
      .number()
      .min(0)
      .optional()
      .describe("Length of the fade to silence at the clip's end. 0 takes the fade away."),
  })
  .refine(({ volumeDb, changeVolumeDb }) => volumeDb === undefined || changeVolumeDb === undefined, {
    message: "Set volumeDb or changeVolumeDb, not both.",
  })
  .refine(({ clipId: _clipId, ...levels }) => Object.keys(levels).length > 0, {
    message: "Give at least one thing to change on the clip.",
  });

export type ClipLevelsChange = z.infer<typeof clipLevelsSchema>;

const sectionColor = z.enum(Object.keys(PALETTE) as [SectionColor, ...SectionColor[]]);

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
      "Analyze a selected audio clip or explicit clipId with optional barRange. Returns compact structured DSP summary (levels, silence, tempo/key estimates with confidence, chords bar by bar, spectral character, landmarks). The key can name the relative major or minor, which has the same notes. Chords are named as major or minor only, so a seventh or suspended chord shows as the nearest of those. Each has a confidence, about how often such a chord is right, and stretches without a clear chord say unknown. Drums, single basslines and melodies have no chords. Bars and beats count from 1, as the user sees them, and assume the audio follows the project tempo. No provider credits. Call before audio-aware edits or alignment; treat estimates as non-ground-truth.",
    inputSchema: z.object({
      clipId: z
        .string()
        .min(1)
        .optional()
        .describe("Audio clip id. Defaults to the sole selected audio clip."),
      barRange: optionalBarRange,
    }),
  },
  understandSample: {
    description:
      "Find out what an audio clip plays, bar by bar: its tempo, key, chords, bass notes and drum pattern. Runs on the user's computer, is free and uploads nothing, so never ask first. The first time it splits the sound into stems, which takes up to a minute. After that the answer is kept in the project and comes back at once. While the stem model is still downloading, which happens once, it leaves out the bass and drums: carry on with the chords, and call it again later only if you need them. Bass notes are written NAME@BEAT:BEATS. Drum patterns have one character per sixteenth, x for a hit. When the user says that a chord, the key or the tempo is wrong, pass it in corrections: it is kept, and wins over what Composer hears.",
    inputSchema: z.object({
      clipId: z
        .string()
        .min(1)
        .optional()
        .describe("Audio clip id. Defaults to the sole selected audio clip."),
      listenAgain: z
        .boolean()
        .optional()
        .describe(
          "True only when the user asks to listen again. Corrections are kept.",
        ),
      corrections: z
        .object({
          tempoBpm: z
            .number()
            .min(20)
            .max(400)
            .optional()
            .describe("The tempo of the recording."),
          key: z
            .object({
              root: z.enum(NOTE_NAMES),
              scale: z.enum(["major", "minor"]),
            })
            .optional(),
          chords: z
            .array(
              z.object({
                bar: z
                  .number()
                  .int()
                  .min(1)
                  .describe("Counted from 1, as the user sees bars."),
                beat: z
                  .number()
                  .min(1)
                  .optional()
                  .describe("Counted from 1. Defaults to 1."),
                beats: z
                  .number()
                  .positive()
                  .optional()
                  .describe(
                    "How long it lasts. Defaults to the end of the bar.",
                  ),
                chord: z
                  .enum(CORRECTED_CHORDS)
                  .describe("The nearest major or minor chord."),
              }),
            )
            .max(200)
            .optional(),
        })
        .optional()
        .describe("Only what the user told you, never your own guess."),
    }),
  },
  turnIntoNotes: {
    description:
      "Write the melody of an audio clip, such as humming or singing, as notes on a new MIDI track in the same place. Hears one voice or instrument, not chords or a full mix. Free and local, so never ask first. Mutes the clip's track unless keepOriginal is true.",
    inputSchema: z.object({
      clipId: z
        .string()
        .min(1)
        .optional()
        .describe("Audio clip id. Defaults to the sole selected audio clip."),
      name: partName.optional().describe('Such as "Piano melody".'),
      instrument: z
        .enum(INSTRUMENT_IDS)
        .optional(),
      keepOriginal: z.boolean().optional(),
    }),
  },
  listenToAudio: {
    description:
      "Let Google Gemini, or Codex for someone without a Gemini key, hear the selected bars, or one audio clip, and describe them: the instruments, the drum pattern and what could be added, and from Gemini also the key and the chords in each bar. Codex can't tell those, so use understandSample for them. Works with any music provider. It cannot tell whether parts fit together, are in tune or are in time. Uploads that audio to Google, as one paid request, or to OpenAI on the user's ChatGPT plan.",
    inputSchema: z.object({
      clipId: z
        .string()
        .min(1)
        .optional()
        .describe(
          "Hear only this audio clip. Leave it out to hear everything that plays in the bars.",
        ),
      barRange: barRangeSchema
        .optional()
        .describe(
          "Bars to hear (0-based startBar, exclusive endBar). Defaults to the whole clip when clipId is set, and is needed without one.",
        ),
    }),
  },
  editNotes: {
    description:
      "Edit MIDI notes in a clip (velocity, transpose, quantize, delete, shorten, or arpeggiate and strum its chords). The change applies immediately, with Undo. Defaults to the selected MIDI clip, timeline bar range, and selected notes when present. Pass trackId to disambiguate when multiple clips overlap the bar range. When a MIDI clip or bars are selected or attached and the user names no other place, pass that clipId and barRange (they override piano-roll selection).",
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
  writeMidi: {
    description: `${MIDI_ONLY} Compose one part by writing its notes. It goes straight onto the timeline, with Undo. Write what a good player of that style would play: real voicings and voice leading, a rhythm with rests, accents and varied velocity. Avoid plain block chords on every bar unless asked for. Finish the phrase. Fit the key and the MIDI parts already there, which getMidiNotes shows. Call it once per part. To change a whole part, write it again with its trackId and exact bars, which keeps the earlier version as a take. For small fixes use editNotes.`,
    inputSchema: z.object({
      part: partName,
      instrument: z
        .enum(INSTRUMENT_IDS)
        .describe("Sound of the new track. For drums, a kit that fits the style: the recorded ones sound real, drum-kit is a plain electronic one. Ignored with trackId."),
      plugin: pluginName
        .optional()
        .describe(
          `${PLUGIN_NAME} Only when the user wants one of their plugins to play the new track. Then pick the closest instrument too, which stands in where the plugin can't play. Ignored with trackId: use setTrackInstrument for a track that exists.`,
        ),
      barRange: chosenBarRange,
      patternBars: z
        .number()
        .int()
        .min(1)
        .max(64)
        .optional()
        .describe(
          "For a part that repeats, such as drums: how many bars you wrote. Composer repeats them to fill barRange. Leave it out when you wrote every bar.",
        ),
      notes: z
        .string()
        .min(1)
        .max(40_000)
        .describe(
          "Comma-separated notes, each as PITCHES@START:LENGTH vVELOCITY, for example: D3 F3 A3 C4@0:1.5 v78, G2@4:0.5 v90. START and LENGTH are in beats and may be decimals. Beat 0 is the start of the part, not of the song. C4 is middle C. Drums: kick C2, snare D2, clap Eb2, closed hat F#2, open hat Bb2, toms F2 A2 D3. Every kit but drum-kit also has side stick C#2, crash C#3 and ride Eb3.",
        ),
      trackId: z
        .string()
        .min(1)
        .max(128)
        .optional()
        .describe(
          "An existing MIDI track to write on, such as the selected one. Leave it out to make a new track; createTrack is not needed.",
        ),
    }),
  },
  generateAudio: {
    description:
      "Generate an audio layer with the active music provider and place it on the timeline with Undo for standalone generation. Describe genre, instrumentation, mood, and energy in the prompt; the project tempo/key are appended automatically. It can be up to 10 minutes long with ElevenLabs, 6 with ACE Music, 5 with Google Lyria or Mureka or 3 with ChatGPT Sound. A part from any of them but ElevenLabs is cut to the bars and, when its beat is clear, matched to the project tempo, which also reports stretch. Empty bars before such a part starts are left out. When Lyria or Mureka says where the verse, chorus and other parts of a full song are, they are added as timeline sections and listed in sectionsAdded. Takes roughly 15-60 seconds, or longer for a full song. Results include structured alignment (signed drift, defaultMode, beatDetection, autoSelectedStretch). High-confidence local beat analysis matching project tempo may auto-select stretch as the default alignment. Report autoSelectedStretch accurately.",
    inputSchema: z.object({
      prompt: z
        .string()
        .min(1)
        .max(1600)
        .describe("Musical description of the layer or song to generate."),
      name: partName,
      barRange: newPartBarRange,
      songLengthSeconds: z
        .number()
        .int()
        .min(ACE_MUSIC_MIN_MS / 1000)
        .max(MAX_PROMPT_MUSIC_LENGTH_MS / 1000)
        .optional()
        .describe(
          "Set this when the user asks for a full song rather than a layer for a bar range. The song starts at barRange.startBar, keeps its whole length, and the project grows to fit it.",
        ),
      trackId: optionalTrackId,
      newTakeOfClipId,
      vocals: z
        .boolean()
        .optional()
        .describe(
          "True for singing. Set it for a full song unless the user wants an instrumental. For a single part, set it only when that part is sung.",
        ),
      lyrics: musicLyricsSchema
        .optional()
        .describe(
          "The words to sing, only when the user gave or asked you for some or ACE Music or Mureka sings, with tags such as [Verse 1] and [Chorus] on their own lines and backing vocals in (round brackets). Leave it out to have them written. ChatGPT Sound can't sing, and speaks them instead.",
        ),
      follow: z
        .object({
          chords: z
            .array(z.string().trim().min(1).max(60))
            .min(1)
            .max(1024)
            .optional()
            .describe(
              'The chords of each bar in order, from the first bar of the part: "Am", or "Am F" for two that share a bar, or "-" for none. A shorter list repeats, so four bars are enough for a loop.',
            ),
          melodyTrackId: z
            .string()
            .min(1)
            .optional()
            .describe("A MIDI track whose top notes in those bars are the melody."),
        })
        .optional()
        .describe(
          "Chords and a melody of the song to build the music around. Only ACE Music can do this.",
        ),
    }),
  },
  draftCompositionPlan: {
    description:
      "Draft an ElevenLabs composition plan (ordered song sections with styles, lyrics, and durations) from a prompt. Always uses ElevenLabs. Free to call. Use for multi-section songs; review/edit the returned chunks, discuss with the user, then generate with generateAudioFromPlan.",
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
          "Total length in bars; converted to milliseconds using the project tempo. Defaults to 32 bars.",
        ),
    }),
  },
  generateAudioFromPlan: {
    description:
      "Generate audio from an ElevenLabs composition plan (from draftCompositionPlan, optionally edited) and place it on the timeline with Undo for standalone generation. A plan longer than the project makes the project longer. Always uses ElevenLabs. Vocals vs instrumental is controlled by section text and styles in the plan—not a separate flag. When syncSections is enabled (default), matching timeline sections are added with the clip. Supports up to 10 minutes. Results include structured alignment (signed drift, defaultMode, beatDetection, autoSelectedStretch). High-confidence local beat analysis matching project tempo may auto-select stretch as the default alignment. Report autoSelectedStretch accurately.",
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
      name: partName,
      startBar: chosenStartBar,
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
      "Regenerate some bars inside one audio clip using the active music provider while preserving surrounding audio. The result is a new take of that clip, and every earlier take is kept. Uploads the clip if the provider has no version of it, such as imported or recorded audio. Never silently falls back to text-only generation.",
    inputSchema: z.object({
      clipId: optionalTrackId.describe(
        "Audio clip to inpaint. Defaults to the sole selected audio clip.",
      ),
      barRange: barRangeSchema.describe(
        "The bars of the clip to change (0-based startBar, exclusive endBar). Go by the user's words first, then by the bars they selected, and otherwise take the whole clip.",
      ),
      prompt: z
        .string()
        .min(1)
        .max(MAX_GENERATION_PROMPT_LENGTH)
        .describe("Describe how the selected range should change."),
      positiveStyles: z.array(z.string().max(200)).max(50).default([]),
      negativeStyles: z.array(z.string().max(200)).max(50).default([]),
      contextAdherence: z.enum(["low", "medium", "high"]).optional(),
    }),
  },
  extendAudioClip: {
    description:
      "Make a song or an audio clip longer: carry on after its end, put an intro before its start, or insert a new section inside it. The new part is a new clip beside the existing audio, which is not changed. Uses the service that made the clip if it has a key, and otherwise the active one. Whatever comes after an inserted part moves later on every track, and one Undo takes it all back. Uploads the clip if the service has no version of it, such as imported or recorded audio.",
    inputSchema: z.object({
      clipId: optionalTrackId.describe(
        "Audio clip to make longer. Defaults to the sole selected audio clip. When a song is already several clips in a row, use the last one for its end, the first one for an intro, and the one that plays at atBar for a new section.",
      ),
      place: z
        .enum(["end", "start", "middle"])
        .describe("end carries on after the clip, start adds an intro, middle inserts at atBar."),
      atBar: z
        .number()
        .int()
        .min(0)
        .optional()
        .describe(
          "For middle only: the bar the new part starts at. 0-based, so bar 1 is 0. Take it from the project's sections or the selection, and ask if you don't know where a part of the song starts.",
        ),
      lengthBars: z.number().int().min(1).max(64).describe("Length of the new part, in bars."),
      prompt: z
        .string()
        .min(1)
        .max(MAX_GENERATION_PROMPT_LENGTH)
        .describe(
          "What happens in the new part, as a noun phrase: a sparse 8-bar breakdown with only pads and a filtered kick, building back up at the end.",
        ),
      lyrics: musicLyricsSchema
        .optional()
        .describe("The words to sing in the new part, only when the user gave or asked you for some."),
      sectionName: z
        .string()
        .min(1)
        .max(60)
        .optional()
        .describe("Set this when the new part is a section of the song, such as Intro, Breakdown or Outro."),
    }),
  },
  generateAudioWithReference: {
    description:
      "Generate a new audio layer conditioned on a selected owned clip or short range using the active music provider. The source clip stays unchanged; output is a separate undoable audio clip. Uploads the source clip if the provider has no version of it. Never silently falls back to text-only generation.",
    inputSchema: z.object({
      clipId: optionalTrackId.describe(
        "Source audio clip for conditioning. Defaults to the attached reference target, then the sole selected audio clip.",
      ),
      barRange: optionalBarRange.describe(
        "Timeline bar range mapped to the source reference. Defaults to the attached reference target or selection.",
      ),
      outputBarRange: chosenBarRange,
      trackId: optionalTrackId.describe(
        "Audio track for the generated clip. Defaults to a selected audio track or creates one.",
      ),
      prompt: z
        .string()
        .min(1)
        .max(MAX_GENERATION_PROMPT_LENGTH)
        .describe("Describe what the new layer should sound like."),
      name: partName,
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
          "True to allow vocals. Defaults to instrumental.",
        ),
    }),
  },
  addLayer: {
    description:
      "Write one new part that fits what is already playing in the bars you pass, such as a bassline, pad, drums or a sung lead vocal, and put it on its own new track. The service hears a mix of those bars. The user's audio is never changed. Uploads that mix to Google Lyria (two paid requests), or to Mureka (one) when that is the active music provider, Lyria has no key or Google blocks the part.",
    inputSchema: z.object({
      prompt: musicLayerPromptSchema.shape.description.describe(
        "The new part, starting with an article: its instrument, character and rhythm. For example: a warm, round, syncopated analog bassline. For singing, describe the voice and delivery, and what the song is about if there are no lyrics: a smoky, laid-back female alto lead vocal singing about late trains.",
      ),
      part: musicLayerPromptSchema.shape.part.describe(
        "The instrument that plays the new part, in 1 to 3 words and at most 16 characters, for example: synth bass. Also names its track, so leave out the genre and mood.",
      ),
      otherParts: musicLayerPromptSchema.shape.otherParts.describe(
        "What is already playing in those bars and must be left out of the new track, for example: the drums and the plucked synth. Take it from the project's tracks.",
      ),
      vocals: z
        .boolean()
        .optional()
        .describe(
          "True when the new part is sung. Needs a range of at least 15 seconds.",
        ),
      lyrics: musicLayerVoiceSchema.shape.lyrics.describe(
        "The words to sing, only when the user gave or asked you for some, with tags such as [Verse] and [Chorus] on their own lines. Leave it out to let Lyria write them. To change some words of a sung clip, pass all of its lyrics with only those words changed.",
      ),
      barRange: newPartBarRange,
      newTakeOfClipId,
    }),
  },
  switchTake: {
    description:
      "Play another take of an audio or MIDI clip, in the same place. Free. Use it to go back to an earlier version, also before changing that version with inpaintAudioSelection or editNotes.",
    inputSchema: z.object({
      clipId: z
        .string()
        .min(1)
        .optional()
        .describe("Defaults to the sole selected clip."),
      takeNumber: z.number().int().min(1).describe("The first take is 1."),
    }),
  },
  separateAudioStems: {
    description:
      "Split one audio clip into stems on new tracks: drums, bass, vocals and everything else. Works on any clip, on the user's own computer: free, and nothing is uploaded, so never ask first. The first time, it downloads a 126 MB model.",
    inputSchema: z.object({
      clipId: optionalTrackId.describe(
        "Audio clip to separate. Defaults to the sole selected audio clip.",
      ),
      vocalsOnly: z
        .boolean()
        .optional()
        .describe(
          "True for just two stems, the vocals and everything else. Use it to take the vocals out of a clip or get them on their own.",
        ),
      useElevenLabs: z
        .boolean()
        .optional()
        .describe(
          "True to upload the clip to ElevenLabs instead, which costs money. Only for separate guitar and piano stems, for files too long for this computer, or when the user asks for ElevenLabs.",
        ),
    }),
  },
  searchSplice: {
    description:
      "Search Splice's sample library with the user's own Splice account. Free. Returns up to 10 sounds a page, with name, pack, tempo, key and length. Use it when the user asks for Splice or for a real sample or loop to use.",
    inputSchema: z.object({
      query: z
        .string()
        .trim()
        .min(1)
        .max(200)
        .describe("What it sounds like, such as 'dusty drum loop, 90 BPM' or 'warm piano in C minor'."),
      kind: z.enum(["loop", "one-shot"]).optional().describe("Leave out for both."),
      page: z.number().int().min(1).max(100).optional().describe("Defaults to 1."),
    }),
  },
  addSpliceSound: {
    description:
      "Download one sound that searchSplice found and put it on the timeline. Uses 1 of the user's Splice credits, so call it without confirmCredit first to get the message to show the user. A loop follows the song's tempo, and the first loop in an empty song sets it. Applied immediately (undoable), but the credit does not come back.",
    inputSchema: z.object({
      soundId: z.uuid().describe("The soundId from searchSplice."),
      startBar: chosenStartBar,
      trackId: z
        .string()
        .min(1)
        .optional()
        .describe("Audio track to put it on. Leave out for a new track."),
      confirmCredit: z
        .boolean()
        .optional()
        .describe("True only after the user agreed, in a later message, to use a credit on this sound."),
    }),
  },
  createTrack: {
    description:
      "Create a new empty MIDI or audio track. Applied immediately (undoable). Use before MIDI generation when the project lacks a suitable track, or to set up song scaffolding (e.g. Drums, Bass, Chords, Lead).",
    inputSchema: z.object({
      kind: z.enum(["midi", "audio"]),
      name: z.string().min(1).max(120).describe("Short track name, e.g. 'Drums'."),
    }),
  },
  setTrackInstrument: {
    description:
      "Change what plays the notes of a MIDI track: one of Composer's own instruments, or a plugin on the user's computer. The notes stay. A plugin starts with its own first sound. Applied immediately (undoable).",
    inputSchema: z
      .object({
        trackId: optionalTrackId.describe("MIDI track id. Defaults to the first selected track."),
        instrument: z.enum(INSTRUMENT_IDS).optional().describe("One of Composer's own instruments."),
        plugin: pluginName.optional().describe(PLUGIN_NAME),
      })
      .refine(({ instrument, plugin }) => (instrument === undefined) !== (plugin === undefined), {
        message: "Give instrument or plugin, not both.",
      }),
  },
  getPluginSettings: {
    description:
      "Read what a plugin is set to, and what else each setting can be. It either plays a MIDI track or is among the effects of any channel. Call it before setPluginSettings, and again after the user changed the plugin or picked a preset.",
    inputSchema: z.object({
      trackId: pluginTrackId,
      effectId: pluginEffectId,
      search: z
        .string()
        .min(1)
        .max(MAX_AGENT_NAME_LENGTH)
        .optional()
        .describe("Only settings with these words in their name. Leave it out to see them all."),
    }),
  },
  buildEffect: {
    description: `Build a new effect with its own knobs from a description, such as "a dusty tape delay with a wobble knob", and put it on a track, a group or the whole mix. Composer first plays a test through it. If that is silent, unchanged or keeps getting louder, nothing is added and you learn why, so correct it and try again. Applied immediately (undoable). Returns the effect's id and what it did to the sound.\n${EFFECT_RECIPE_GUIDE}`,
    inputSchema: z.object({
      trackId: builtEffectTrackId,
      position: effectSwitch.position,
      effect: effectRecipeInputSchema,
    }),
  },
  getBuiltEffect: {
    description:
      "Read how an effect from buildEffect is made: its knobs as they are set, and its blocks. Call it before changing its blocks with changeBuiltEffect.",
    inputSchema: z.object({ trackId: builtEffectTrackId, effectId: builtEffectId }),
  },
  changeBuiltEffect: {
    description:
      "Change an effect from buildEffect. knobs turns its knobs. effect rebuilds it, for a new knob or another sound: give the whole effect, written as for buildEffect, and keep the ids of knobs that stay, so that they stay where the user put them. Tested and applied like buildEffect. enabled switches it on or off, and position moves it. removeEffects in mixTracks takes it away.",
    inputSchema: z
      .object({
        trackId: builtEffectTrackId,
        effectId: builtEffectId,
        effect: effectRecipeInputSchema.optional(),
        knobs: z
          .array(z.object({ id: z.string().min(1).max(32), value: z.number().describe("In the unit of the knob.") }))
          .min(1)
          .max(MAX_RECIPE_KNOBS)
          .optional(),
        enabled: effectSwitch.enabled,
        position: effectSwitch.position,
      })
      .refine(({ trackId: _, effectId: __, ...changes }) => Object.values(changes).some((change) => change !== undefined), {
        message: "Give knobs, effect, enabled or position.",
      }),
  },
  setPluginSettings: {
    description:
      "Change the sound of a plugin by its settings, whether it plays a MIDI track or is among the effects of a channel. Composer plays a short test through it before and after, and returns whether the sound changed, and its loudness and brightness. Applied immediately (undoable).",
    inputSchema: z.object({
      trackId: pluginTrackId,
      effectId: pluginEffectId,
      changes: z
        .array(
          z.object({
            setting: z.string().min(1).max(MAX_AGENT_NAME_LENGTH).describe("Its exact name from getPluginSettings."),
            value: z
              .string()
              .min(1)
              .max(MAX_AGENT_NAME_LENGTH)
              .describe('As getPluginSettings shows it, such as "300 Hz", "1.5 s", "50 %" or one of the choices.'),
          }),
        )
        .min(1)
        .max(MAX_PLUGIN_CHANGES),
    }),
  },
  searchSerumPresets: {
    description:
      "Search the user's Serum presets by name and folder, for a sound to load with loadSerumPreset. Returns names, best matches first, not how they sound.",
    inputSchema: z.object({
      search: z
        .string()
        .min(1)
        .max(MAX_AGENT_NAME_LENGTH)
        .optional()
        .describe(
          'Words that may be in a fitting name or folder, and last the kind of sound: pad, bass, lead, pluck, keys, bell, chord, sequence, fx, drum, vocal, wobble, brass, strings or synth. For example "warm soft dream pad". Presets with any of the words are found. Leave it out to list the folders.',
        ),
    }),
  },
  loadSerumPreset: {
    description:
      "Give a MIDI track that Serum plays the sound of one of the user's presets, in place of the sound it has. Returns what its author wrote about it, its macro knobs by what they do, which are also their names in setPluginSettings, and its loudness and brightness. Applied immediately (undoable).",
    inputSchema: z.object({
      trackId: optionalTrackId.describe("MIDI track that Serum plays. Defaults to the first selected track."),
      preset: z.string().min(1).max(MAX_PRESET_NAME_LENGTH).describe("Exact name from searchSerumPresets, with its folder."),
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
      "Trim a single clip to new absolute timeline bounds. Give only the start or only the end to leave the other where it is. Applied immediately (undoable).",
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
        startBeat: z
          .number()
          .optional()
          .describe("Absolute timeline start beat. Used instead of startBar."),
        durationBeats: z
          .number()
          .positive()
          .optional()
          .describe("Resulting clip length in beats, from its start. Used instead of endBar."),
      })
      .refine(
        ({ startBar, endBar, startBeat, durationBeats }) =>
          (startBar ?? endBar ?? startBeat ?? durationBeats) !== undefined,
        { message: "Give a new start, a new end or a new length for the clip." },
      ),
  },
  setClipLevels: {
    description:
      "Change the volume of single audio clips, and fade them in or out. Put every clip of one request in one call, so that one Undo reverts it all. Settings left out stay as they are. MIDI clips have no volume or fades: use editNotes or automateTracks for those. Applied immediately (undoable). Returns the new levels of each clip.",
    inputSchema: z.object({ clips: z.array(clipLevelsSchema).min(1).max(64) }),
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
    description: "Mute or unmute a track, a group or a shared effect. Applied immediately (undoable).",
    inputSchema: z.object({
      trackId: optionalTrackId.describe(
        "Track id. Defaults to the first selected track.",
      ),
      mute: z.boolean(),
    }),
  },
  setTrackSolo: {
    description: "Solo or unsolo a track or a group. Every soloed track is heard together, so to hear one alone, unsolo the others first. Applied immediately (undoable).",
    inputSchema: z.object({
      trackId: optionalTrackId.describe(
        "Track id. Defaults to the first selected track.",
      ),
      solo: z.boolean(),
    }),
  },
  mixTracks: {
    description:
      "Change the volume, pan and effects (EQ, compressor, limiter, gate, de-esser, reverb, delay, filter, distortion, saturator, bitcrusher, chorus, flanger, phaser, tremolo, utility, and the user's own effect plugins) of whole tracks, groups, shared effects or the whole mix, and how much of a track goes into shared effects. Also adds, removes and reorders effects. Put every track of one request in one call, so that one Undo reverts it all. Settings left out stay as they are. Applied immediately (undoable). Returns the new mix of each track, and what the change did to the sound.",
    inputSchema: z.object({
      tracks: z.array(trackMixChangeSchema).min(1).max(64),
    }),
  },
  automateTracks: {
    description:
      "Change the volume, pan or an effect setting of tracks, groups or the whole mix over time, such as a filter sweep, a fade or a louder chorus. Each curve runs straight from point to point. Before its first point the track uses its own setting, and after its last point it stays there, so add a point to come back. For a jump, put two points 0.01 bar apart. The effect has to be on the track already. Put every curve of one request in one call. Applied immediately (undoable). Returns the new mix of each track, and what the change did to the sound around the points.",
    inputSchema: z.object({
      curves: z.array(automationCurveSchema).min(1).max(64),
    }),
  },
  renameTracks: {
    description:
      "Rename tracks and groups. Put every new name of one request in one call, so that one Undo reverts it all. Applied immediately (undoable).",
    inputSchema: z.object({
      names: z
        .array(
          z.object({
            trackId: z.string().min(1).describe("Track or group id from getProjectOverview."),
            name: z.string().trim().min(1).max(MAX_TRACK_NAME_LENGTH),
          }),
        )
        .min(1)
        .max(64),
    }),
  },
  groupTracks: {
    description:
      "Put tracks in a group, so one fader and one set of effects works on all of them, such as all the drums. Give groupId to rename an existing group or change its tracks. Applied immediately (undoable). Returns the group id for mixTracks.",
    inputSchema: z.object({
      groupId: z.string().min(1).optional().describe("Leave out for a new group."),
      name: z.string().trim().min(1).max(64),
      trackIds: z.array(z.string().min(1)).min(1).max(64).describe("Every track the group should have."),
    }),
  },
  addSharedEffect: {
    description:
      "Add one reverb or delay that several tracks or groups share, so they sound like they are in the same space. Applied immediately (undoable). Returns the effect id for mixTracks, which changes its settings, and what it did to the sound.",
    inputSchema: z.object({
      type: z.enum(["reverb", "delay"]),
      sends: z
        .array(z.object({ channelId: z.string().min(1).describe("Track or group id."), amount: sendAmount }))
        .min(1)
        .max(64),
    }),
  },
  removeGroupOrEffect: {
    description:
      "Ungroup a group, which keeps its tracks, or remove a shared effect. Applied immediately (undoable).",
    inputSchema: z.object({ id: z.string().min(1).describe("Group or shared effect id.") }),
  },
  arrangeSong: {
    description:
      "Change the form of the song: repeat, move or delete a section or any bars with all their music, or insert empty bars. Works on every track at once, cuts clips where needed, and takes automation and section labels along. What comes after moves to make room or close the gap. Put every change of one request in one call, so that one Undo reverts it all. They run in order, and each one counts bars in the song as the ones before it left it, so prefer sectionId. Applied immediately (undoable). Returns every section with its id and new bars.",
    inputSchema: z.object({
      changes: z.array(songArrangementSchema).min(1).max(32),
    }),
  },
  editSections: {
    description:
      "Add, change and remove the named sections of the song (Intro, Verse, Drop). Put every change of one request in one call, so that one Undo reverts it all. Only the result has to fit: sections cannot overlap, so to put one inside another, shorten that one in the same call. The song gets longer if a section ends after it. Changes only the labels: to change the music with them, use arrangeSong. Applied immediately (undoable). Returns every section with its id.",
    inputSchema: z
      .object({
        add: z
          .array(
            z.object({
              name: sectionName,
              startBar: sectionStartBar,
              endBar: sectionEndBar,
              color: sectionColor.optional().describe("Leave out to have one picked."),
            }),
          )
          .min(1)
          .max(MAX_SECTION_EDITS)
          .optional(),
        update: z
          .array(
            z.object({
              sectionId: z.string().min(1),
              name: sectionName.optional(),
              startBar: sectionStartBar.optional(),
              endBar: sectionEndBar.optional(),
              color: sectionColor.optional(),
            }),
          )
          .min(1)
          .max(MAX_SECTION_EDITS)
          .optional()
          .describe("Renames, moves, resizes or recolors sections. What you leave out stays."),
        remove: z
          .array(z.string().min(1))
          .min(1)
          .max(MAX_SECTION_EDITS)
          .optional()
          .describe("Section ids. The music in those bars stays."),
      })
      .refine(({ add, update, remove }) => Boolean(add ?? update ?? remove), {
        message: "Give at least one section to add, update or remove.",
      }),
  },
  setTempo: {
    description: 
      "Set the project tempo in BPM (20-300). Notes, recordings, matched loops and generated audio follow and keep their pitch. Other imports keep their speed. Applied immediately (undoable).",
    inputSchema: z.object({ tempo: z.number().min(20).max(300) }),
  },
  setTimeSignature: {
    description:
      "Set the project's time signature. Notes and audio stay where they are, and the bar lines move. The tempo keeps counting quarter notes. Applied immediately (undoable).",
    inputSchema: z.object({ timeSignature: z.enum(TIME_SIGNATURE_LABELS) }),
  },
  setKey: {
    description:
      "Change the song's key, scale or both. Moves the notes and audio of the whole song to it by the shortest way, and leaves drums alone. Set moveMusic to false only to correct what the key is called, when the user says the song already is in that key. Audio cannot change from major to minor, only move up or down: the result says how the music moved, so tell the user. Applied immediately (undoable).",
    inputSchema: z
      .object({
        key: z.enum(NOTE_NAMES).optional().describe("Leave out to keep the key."),
        scale: z.enum(SCALE_NAMES).optional().describe("Leave out to keep the scale."),
        moveMusic: z.boolean().optional().describe("Defaults to true."),
        drumTrackIds: z
          .array(z.string().min(1))
          .max(MAX_PROJECT_TRACKS)
          .optional()
          .describe(
            "Audio tracks that hold only drums or percussion, so they keep their pitch. Drum kits, and tracks with drums in their name, are left alone anyway.",
          ),
      })
      .refine(({ key, scale }) => Boolean(key ?? scale), { message: "Give a key, a scale or both." }),
  },
} as const;

export type AgentToolCallName = keyof typeof AGENT_TOOL_DEFINITIONS;

export type AgentToolInput<Name extends AgentToolCallName> = z.infer<
  (typeof AGENT_TOOL_DEFINITIONS)[Name]["inputSchema"]
>;

export const AGENT_TOOL_NAMES = Object.keys(
  AGENT_TOOL_DEFINITIONS,
) as AgentToolCallName[];

export function isAgentToolName(name: string): name is AgentToolCallName {
  return name in AGENT_TOOL_DEFINITIONS;
}
