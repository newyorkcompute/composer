import { z } from "zod";
import { MAX_PROJECT_SECTIONS, type Project } from "./types";
import { clipTimingSchema } from "./clip-timing-schema";
import { sampleProfileSchema } from "./sample-profile";
import { NOTE_NAMES, SCALE_NAMES } from "./music-theory";
import {
  defaultInstrumentIdForTrackName,
  INSTRUMENT_IDS,
} from "./instrument-ids";
import {
  barRangeSchema,
  barSchema,
  credentialSafeAudioGenerationMetadataSchema,
  credentialSafeElevenLabsAudioGenerationMetadataSchema,
  credentialSafeElevenLabsAudioGenerationMetadataV7Schema,
} from "./music-generation-provenance";
import { audioClipAlignmentSchema } from "./audio-clip-alignment";
import { MAX_CLIP_TAKES, MAX_TAKE_PARTS } from "./clip-take-assets";
import { MAX_TRACK_SAMPLES } from "./track-samples";
import {
  cloneTrackInserts,
  pluginSoundSchema,
  trackInsertsSchema,
} from "./track-inserts";
import {
  DEFAULT_LEGACY_TRACK_INSERTS,
  legacyTrackInsertsSchema,
  migrateLegacyTrackInserts,
} from "./legacy-track-inserts";
import {
  cloneTrackAutomation,
  trackAutomationSchema,
} from "./track-automation";

export const PROJECT_FILE_FORMAT_VERSION = 19 as const;
const LEGACY_PROJECT_FILE_FORMAT_VERSION_V18 = 18 as const;
const LEGACY_PROJECT_FILE_FORMAT_VERSION_V17 = 17 as const;
const LEGACY_PROJECT_FILE_FORMAT_VERSION_V16 = 16 as const;
const LEGACY_PROJECT_FILE_FORMAT_VERSION_V15 = 15 as const;
const LEGACY_PROJECT_FILE_FORMAT_VERSION_V14 = 14 as const;
const LEGACY_PROJECT_FILE_FORMAT_VERSION_V13 = 13 as const;
const LEGACY_PROJECT_FILE_FORMAT_VERSION_V12 = 12 as const;
const LEGACY_PROJECT_FILE_FORMAT_VERSION_V11 = 11 as const;
const LEGACY_PROJECT_FILE_FORMAT_VERSION_V10 = 10 as const;
const LEGACY_PROJECT_FILE_FORMAT_VERSION_V9 = 9 as const;
const LEGACY_PROJECT_FILE_FORMAT_VERSION_V8 = 8 as const;
const LEGACY_PROJECT_FILE_FORMAT_VERSION_V7 = 7 as const;
const LEGACY_PROJECT_FILE_FORMAT_VERSION_V6 = 6 as const;
const LEGACY_PROJECT_FILE_FORMAT_VERSION_V5 = 5 as const;
const LEGACY_PROJECT_FILE_FORMAT_VERSION_V4 = 4 as const;
const LEGACY_PROJECT_FILE_FORMAT_VERSION_V3 = 3 as const;
const LEGACY_PROJECT_FILE_FORMAT_VERSION_V2 = 2 as const;
const LEGACY_PROJECT_FILE_FORMAT_VERSION_V1 = 1 as const;

export const MAX_PITCH_SEMITONES = 24;
export const MAX_CLIPS_PER_TRACK = 1024;
export const MAX_NOTES_PER_CLIP = 10_000;
export const MIN_NOTE_BEATS = 0.001;
export const MAX_PROJECT_TRACKS = 256;

const idSchema = z.string().trim().min(1).max(128);
const nameSchema = z.string().trim().min(1).max(200);
const beatSchema = z.number().finite().min(0).max(1_000_000);

export const persistedHexColorSchema = z
  .string()
  .regex(/^#[0-9A-Fa-f]{6}$/);

const URL_SCHEME_PATTERN = /^[a-zA-Z][a-zA-Z0-9+.-]*:/;
const SAFE_ASSET_PATH_PATTERN = /^assets\/[a-zA-Z0-9][a-zA-Z0-9._/-]*$/;

export const audioAssetPathSchema = z
  .string()
  .trim()
  .min(1)
  .max(512)
  .refine((path) => !URL_SCHEME_PATTERN.test(path), {
    message: "asset path must not contain a URL scheme",
  })
  .refine((path) => !/^[a-zA-Z]:/.test(path), {
    message: "asset path must not be an absolute path",
  })
  .refine((path) => !path.startsWith("/") && !path.startsWith("\\"), {
    message: "asset path must be project-relative",
  })
  .refine((path) => !path.includes("\\"), {
    message: "asset path must use forward slashes",
  })
  .refine((path) => !path.includes(".."), {
    message: "asset path must not contain traversal segments",
  })
  .refine((path) => path.startsWith("assets/"), {
    message: "asset path must be under assets/",
  })
  .refine((path) => SAFE_ASSET_PATH_PATTERN.test(path), {
    message: "asset path contains invalid characters",
  });

export const timeSignatureSchema = z.object({
  beatsPerBar: z.number().int().min(1).max(32),
  beatUnit: z.number().int().min(1).max(32),
});

export const selectionSchema = z.object({
  trackIds: z.array(idSchema).max(MAX_PROJECT_TRACKS),
  clipIds: z.array(idSchema).max(MAX_PROJECT_TRACKS * MAX_CLIPS_PER_TRACK),
  noteIds: z.array(idSchema).max(MAX_NOTES_PER_CLIP),
  barRange: barRangeSchema.nullable(),
  channelId: idSchema.optional(),
});

export const sectionSchema = z
  .object({
    id: idSchema,
    name: nameSchema,
    startBar: barSchema,
    endBar: barSchema,
    color: persistedHexColorSchema.optional(),
  })
  .refine((section) => section.endBar > section.startBar, {
    message: "section endBar must be greater than startBar",
  });

export const midiNoteSchema = z.object({
  id: idSchema,
  pitch: z.number().int().min(0).max(127),
  startBeat: beatSchema,
  durationBeats: beatSchema.min(MIN_NOTE_BEATS),
  velocity: z.number().int().min(1).max(127),
});

const takeNumberSchema = z.number().int().min(1).max(100_000);

const midiClipTakeSchema = z.object({
  number: takeNumberSchema,
  id: idSchema.optional(),
  startBeat: beatSchema,
  notes: z.array(midiNoteSchema).max(MAX_NOTES_PER_CLIP),
});

export const midiClipSchema = z
  .object({
    id: idSchema,
    trackId: idSchema,
    name: nameSchema,
    startBeat: beatSchema,
    durationBeats: beatSchema.min(0.001),
    loopOffsetBeats: beatSchema.optional(),
    loopLengthBeats: beatSchema.min(0.001).optional(),
    notes: z.array(midiNoteSchema).max(MAX_NOTES_PER_CLIP),
    locked: z.boolean(),
    color: persistedHexColorSchema.optional(),
    take: midiClipTakeSchema.pick({ number: true, id: true }).optional(),
    otherTakes: z.array(midiClipTakeSchema).max(MAX_CLIP_TAKES).optional(),
  })
  .refine(
    (clip) =>
      clip.loopLengthBeats === undefined ||
      (clip.loopOffsetBeats ?? 0) + clip.loopLengthBeats <= clip.durationBeats,
    {
      message: "loop region must fit within clip duration",
    },
  );

const legacyAudioClipSchema = z.object({
  id: idSchema,
  trackId: idSchema,
  name: nameSchema,
  startBeat: beatSchema,
  durationBeats: beatSchema.min(0.001),
  assetPath: audioAssetPathSchema,
  locked: z.boolean(),
});

const v3AudioClipSchema = legacyAudioClipSchema.extend({
  sourceOffsetBeats: beatSchema.optional(),
});

const legacyV4AudioClipSchema = v3AudioClipSchema.safeExtend({
  gain: z.number().finite().min(0).max(2).optional(),
  fadeInBeats: beatSchema.optional(),
  fadeOutBeats: beatSchema.optional(),
  fadeInOffsetBeats: beatSchema.optional(),
  fadeOutOffsetBeats: beatSchema.optional(),
  fadeOutAnchorBeats: beatSchema.optional(),
});

const v6AudioClipSchema = legacyV4AudioClipSchema.safeExtend({
  sourceOffsetBeats: beatSchema,
  gain: z.number().finite().min(0).max(2),
  fadeInBeats: beatSchema,
  fadeOutBeats: beatSchema,
  fadeInOffsetBeats: beatSchema,
  fadeOutOffsetBeats: beatSchema,
  fadeOutAnchorBeats: beatSchema,
});

const legacyV7AudioClipSchema = v6AudioClipSchema.safeExtend({
  generationMetadata:
    credentialSafeElevenLabsAudioGenerationMetadataV7Schema.optional(),
});

const legacyV8AudioClipSchema = v6AudioClipSchema.safeExtend({
  generationMetadata:
    credentialSafeElevenLabsAudioGenerationMetadataSchema.optional(),
});

const clipTakeFitSchema = z.object({
  number: takeNumberSchema,
  gain: z.number().finite().min(0).max(16),
  shiftBeats: z.number().finite().min(-1_000_000).max(1_000_000),
  hiddenStart: z
    .object({ beats: beatSchema, loopLengthBeats: beatSchema.min(0.001).optional() })
    .optional(),
});

const clipTakeSchema = clipTakeFitSchema.extend({
  assetPath: audioAssetPathSchema,
  alignment: audioClipAlignmentSchema.optional(),
  timing: clipTimingSchema.optional(),
  generationMetadata: credentialSafeAudioGenerationMetadataSchema.optional(),
});

const positionInFirstTakeSchema = z.number().finite().min(-1_000_000).max(1_000_000);

const takePartSchema = z.object({
  number: takeNumberSchema,
  startBeat: positionInFirstTakeSchema,
  endBeat: positionInFirstTakeSchema,
});

export const audioClipSchema = legacyV8AudioClipSchema
  .omit({ generationMetadata: true })
  .safeExtend({
    alignment: audioClipAlignmentSchema.optional(),
    color: persistedHexColorSchema.optional(),
    loopLengthBeats: beatSchema.min(0.001).optional(),
    reversedFromBeats: beatSchema.min(0.001).optional(),
    pitchSemitones: z
      .number()
      .int()
      .min(-MAX_PITCH_SEMITONES)
      .max(MAX_PITCH_SEMITONES)
      .optional(),
    timing: clipTimingSchema.optional(),
    sampleProfile: sampleProfileSchema.optional(),
    generationMetadata: credentialSafeAudioGenerationMetadataSchema.optional(),
    take: clipTakeFitSchema.optional(),
    otherTakes: z.array(clipTakeSchema).max(MAX_CLIP_TAKES).optional(),
    takeParts: z.array(takePartSchema).max(MAX_TAKE_PARTS).optional(),
  })
  .refine(
    (clip) =>
      clip.loopLengthBeats === undefined ||
      clip.loopLengthBeats <= clip.durationBeats + 1e-6,
    {
      message: "loop length must fit within clip duration",
    },
  );

const legacyTrackBaseSchema = z.object({
  id: idSchema,
  name: nameSchema,
  mute: z.boolean(),
  solo: z.boolean(),
  volume: z.number().finite().min(0).max(2),
  locked: z.boolean(),
});

const trackBaseSchema = legacyTrackBaseSchema.extend({
  pan: z.number().finite().min(-1).max(1),
  inserts: trackInsertsSchema,
});

const legacyV9TrackBaseSchema = trackBaseSchema.omit({ inserts: true });

export const instrumentIdSchema = z.enum(INSTRUMENT_IDS);

const legacyMidiTrackSchema = legacyTrackBaseSchema.extend({
  kind: z.literal("midi"),
  clips: z.array(midiClipSchema).max(1024),
});

const v5MidiTrackSchema = legacyMidiTrackSchema.extend({
  instrumentId: instrumentIdSchema,
});

const legacyV10TrackBaseSchema = trackBaseSchema.extend({
  inserts: legacyTrackInsertsSchema,
});

const colorSlotSchema = z.number().int().min(0).max(255);

const sendsSchema = z.record(idSchema, z.number().finite().min(0).max(1));

const currentTrackBaseSchema = trackBaseSchema.extend({
  automation: trackAutomationSchema,
  colorSlot: colorSlotSchema.optional(),
  groupId: idSchema.optional(),
  sends: sendsSchema.optional(),
});

const legacyV10MidiTrackSchema = legacyV10TrackBaseSchema.extend({
  kind: z.literal("midi"),
  clips: z.array(midiClipSchema).max(1024),
  instrumentId: instrumentIdSchema,
});

const legacyV10AudioTrackSchema = legacyV10TrackBaseSchema.extend({
  kind: z.literal("audio"),
  clips: z.array(audioClipSchema).max(1024),
});

const legacyV10TrackSchema = z.discriminatedUnion("kind", [
  legacyV10MidiTrackSchema,
  legacyV10AudioTrackSchema,
]);

const trackSampleSchema = z.object({
  name: nameSchema,
  assetPath: audioAssetPathSchema,
  pitch: midiNoteSchema.shape.pitch,
  part: z
    .object({
      startSeconds: z.number().finite().min(0),
      endSeconds: z.number().finite().positive(),
      isReversed: z.boolean().optional(),
    })
    .refine(({ startSeconds, endSeconds }) => endSeconds > startSeconds, {
      message: "a part has to end after it starts",
    })
    .optional(),
});

export const midiTrackSchema = currentTrackBaseSchema.extend({
  kind: z.literal("midi"),
  clips: z.array(midiClipSchema).max(1024),
  instrumentId: instrumentIdSchema,
  plugin: pluginSoundSchema.optional(),
  samples: z.array(trackSampleSchema).max(MAX_TRACK_SAMPLES).optional(),
});

const legacyV9MidiTrackSchema = legacyV9TrackBaseSchema.extend({
  kind: z.literal("midi"),
  clips: z.array(midiClipSchema).max(1024),
  instrumentId: instrumentIdSchema,
});

export const audioTrackSchema = currentTrackBaseSchema.extend({
  kind: z.literal("audio"),
  clips: z.array(audioClipSchema).max(MAX_CLIPS_PER_TRACK),
});

const legacyV9AudioTrackSchema = legacyV9TrackBaseSchema.extend({
  kind: z.literal("audio"),
  clips: z.array(audioClipSchema).max(1024),
});

export const trackSchema = z.discriminatedUnion("kind", [
  midiTrackSchema,
  audioTrackSchema,
]);

const legacyV11TrackSchema = z.discriminatedUnion("kind", [
  midiTrackSchema.extend({ inserts: legacyTrackInsertsSchema }),
  audioTrackSchema.extend({ inserts: legacyTrackInsertsSchema }),
]);

const legacyAudioTrackSchema = legacyTrackBaseSchema.extend({
  kind: z.literal("audio"),
  clips: z.array(legacyAudioClipSchema).max(1024),
});

const legacyTrackSchema = z.discriminatedUnion("kind", [
  legacyMidiTrackSchema,
  legacyAudioTrackSchema,
]);

const v3AudioTrackSchema = legacyTrackBaseSchema.extend({
  kind: z.literal("audio"),
  clips: z.array(v3AudioClipSchema).max(1024),
});

const legacyV4AudioTrackSchema = legacyTrackBaseSchema.extend({
  kind: z.literal("audio"),
  clips: z.array(legacyV4AudioClipSchema).max(1024),
});

const v5AudioTrackSchema = legacyTrackBaseSchema.extend({
  kind: z.literal("audio"),
  clips: z.array(v6AudioClipSchema).max(1024),
});

const v3TrackSchema = z.discriminatedUnion("kind", [
  legacyMidiTrackSchema,
  v3AudioTrackSchema,
]);

const v5TrackSchema = z.discriminatedUnion("kind", [
  v5MidiTrackSchema,
  v5AudioTrackSchema,
]);

const legacyV8AudioTrackSchema = legacyV9TrackBaseSchema.extend({
  kind: z.literal("audio"),
  clips: z.array(legacyV8AudioClipSchema).max(1024),
});

const legacyV8TrackSchema = z.discriminatedUnion("kind", [
  legacyV9MidiTrackSchema,
  legacyV8AudioTrackSchema,
]);

const legacyV9TrackSchema = z.discriminatedUnion("kind", [
  legacyV9MidiTrackSchema,
  legacyV9AudioTrackSchema,
]);

const legacyV8ProjectSchema = z.object({
  id: idSchema,
  name: nameSchema,
  tempo: z.number().finite().min(20).max(300),
  key: z.enum(NOTE_NAMES),
  scale: z.enum(SCALE_NAMES),
  timeSignature: timeSignatureSchema,
  lengthBars: z.number().int().min(1).max(10_000),
  masterVolume: z.number().finite().min(0).max(1),
  tracks: z.array(legacyV8TrackSchema).max(256),
  sections: z.array(sectionSchema).max(MAX_PROJECT_SECTIONS),
  selection: selectionSchema,
});

const legacyV10ProjectSchema = z.object({
  id: idSchema,
  name: nameSchema,
  tempo: z.number().finite().min(20).max(300),
  key: z.enum(NOTE_NAMES),
  scale: z.enum(SCALE_NAMES),
  timeSignature: timeSignatureSchema,
  lengthBars: z.number().int().min(1).max(10_000),
  masterVolume: z.number().finite().min(0).max(1),
  tracks: z.array(legacyV10TrackSchema).max(256),
  sections: z.array(sectionSchema).max(MAX_PROJECT_SECTIONS),
  selection: selectionSchema,
});

const trackGroupSchema = z.object({
  id: idSchema,
  name: nameSchema,
  mute: z.boolean(),
  solo: z.boolean(),
  volume: z.number().finite().min(0).max(2),
  inserts: trackInsertsSchema,
  automation: trackAutomationSchema.default([]),
  colorSlot: colorSlotSchema,
  collapsed: z.boolean(),
  sends: sendsSchema.optional(),
});

const sharedEffectSchema = trackGroupSchema.pick({
  id: true,
  name: true,
  mute: true,
  volume: true,
  inserts: true,
});

export const projectSchema = z.object({
  id: idSchema,
  name: nameSchema,
  tempo: z.number().finite().min(20).max(300),
  key: z.enum(NOTE_NAMES),
  scale: z.enum(SCALE_NAMES),
  timeSignature: timeSignatureSchema,
  lengthBars: z.number().int().min(1).max(10_000),
  masterVolume: z.number().finite().min(0).max(1),
  masterInserts: trackInsertsSchema.default([]),
  masterAutomation: trackAutomationSchema.default([]),
  tracks: z.array(trackSchema).max(MAX_PROJECT_TRACKS),
  groups: z.array(trackGroupSchema).max(MAX_PROJECT_TRACKS).default([]),
  sharedEffects: z.array(sharedEffectSchema).max(MAX_PROJECT_TRACKS).default([]),
  sections: z.array(sectionSchema).max(MAX_PROJECT_SECTIONS),
  selection: selectionSchema,
  removedTakeAssets: z.array(audioAssetPathSchema).max(10_000).optional(),
  barOrderId: idSchema.optional(),
});

const legacyV11ProjectSchema = projectSchema.extend({
  tracks: z.array(legacyV11TrackSchema).max(256),
});

const legacyV9ProjectSchema = z.object({
  id: idSchema,
  name: nameSchema,
  tempo: z.number().finite().min(20).max(300),
  key: z.enum(NOTE_NAMES),
  scale: z.enum(SCALE_NAMES),
  timeSignature: timeSignatureSchema,
  lengthBars: z.number().int().min(1).max(10_000),
  masterVolume: z.number().finite().min(0).max(1),
  tracks: z.array(legacyV9TrackSchema).max(256),
  sections: z.array(sectionSchema).max(MAX_PROJECT_SECTIONS),
  selection: selectionSchema,
});

const legacyProjectSchema = z.object({
  id: idSchema,
  name: nameSchema,
  tempo: z.number().finite().min(20).max(300),
  key: z.enum(NOTE_NAMES),
  scale: z.enum(SCALE_NAMES),
  timeSignature: timeSignatureSchema,
  lengthBars: z.number().int().min(1).max(10_000),
  tracks: z.array(legacyTrackSchema).max(256),
  sections: z.array(sectionSchema).max(MAX_PROJECT_SECTIONS),
  selection: selectionSchema,
});

const v3ProjectSchema = z.object({
  id: idSchema,
  name: nameSchema,
  tempo: z.number().finite().min(20).max(300),
  key: z.enum(NOTE_NAMES),
  scale: z.enum(SCALE_NAMES),
  timeSignature: timeSignatureSchema,
  lengthBars: z.number().int().min(1).max(10_000),
  tracks: z.array(v3TrackSchema).max(256),
  sections: z.array(sectionSchema).max(MAX_PROJECT_SECTIONS),
  selection: selectionSchema,
});

const legacyV4ProjectSchema = z.object({
  id: idSchema,
  name: nameSchema,
  tempo: z.number().finite().min(20).max(300),
  key: z.enum(NOTE_NAMES),
  scale: z.enum(SCALE_NAMES),
  timeSignature: timeSignatureSchema,
  lengthBars: z.number().int().min(1).max(10_000),
  tracks: z.array(
    z.discriminatedUnion("kind", [legacyMidiTrackSchema, legacyV4AudioTrackSchema]),
  ).max(256),
  sections: z.array(sectionSchema).max(MAX_PROJECT_SECTIONS),
  selection: selectionSchema,
});

const legacyV5ProjectSchema = z.object({
  id: idSchema,
  name: nameSchema,
  tempo: z.number().finite().min(20).max(300),
  key: z.enum(NOTE_NAMES),
  scale: z.enum(SCALE_NAMES),
  timeSignature: timeSignatureSchema,
  lengthBars: z.number().int().min(1).max(10_000),
  tracks: z.array(v5TrackSchema).max(256),
  sections: z.array(sectionSchema).max(MAX_PROJECT_SECTIONS),
  selection: selectionSchema,
});

const legacyV6AudioTrackSchema = legacyV9TrackBaseSchema.extend({
  kind: z.literal("audio"),
  clips: z.array(v6AudioClipSchema).max(1024),
});

const legacyV6TrackSchema = z.discriminatedUnion("kind", [
  legacyV9MidiTrackSchema,
  legacyV6AudioTrackSchema,
]);

const legacyV6ProjectSchema = z.object({
  id: idSchema,
  name: nameSchema,
  tempo: z.number().finite().min(20).max(300),
  key: z.enum(NOTE_NAMES),
  scale: z.enum(SCALE_NAMES),
  timeSignature: timeSignatureSchema,
  lengthBars: z.number().int().min(1).max(10_000),
  masterVolume: z.number().finite().min(0).max(1),
  tracks: z.array(legacyV6TrackSchema).max(256),
  sections: z.array(sectionSchema).max(MAX_PROJECT_SECTIONS),
  selection: selectionSchema,
});

const legacyV7AudioTrackSchema = legacyV9TrackBaseSchema.extend({
  kind: z.literal("audio"),
  clips: z.array(legacyV7AudioClipSchema).max(1024),
});

const legacyV7TrackSchema = z.discriminatedUnion("kind", [
  legacyV9MidiTrackSchema,
  legacyV7AudioTrackSchema,
]);

const legacyV7ProjectSchema = z.object({
  id: idSchema,
  name: nameSchema,
  tempo: z.number().finite().min(20).max(300),
  key: z.enum(NOTE_NAMES),
  scale: z.enum(SCALE_NAMES),
  timeSignature: timeSignatureSchema,
  lengthBars: z.number().int().min(1).max(10_000),
  masterVolume: z.number().finite().min(0).max(1),
  tracks: z.array(legacyV7TrackSchema).max(256),
  sections: z.array(sectionSchema).max(MAX_PROJECT_SECTIONS),
  selection: selectionSchema,
});

const legacyV9ProjectFileDocumentSchema = z.object({
  formatVersion: z.literal(LEGACY_PROJECT_FILE_FORMAT_VERSION_V9),
  project: legacyV9ProjectSchema,
});

const legacyV10ProjectFileDocumentSchema = z.object({
  formatVersion: z.literal(LEGACY_PROJECT_FILE_FORMAT_VERSION_V10),
  project: legacyV10ProjectSchema,
});

const legacyV11ProjectFileDocumentSchema = z.object({
  formatVersion: z.literal(LEGACY_PROJECT_FILE_FORMAT_VERSION_V11),
  project: legacyV11ProjectSchema,
});

export const projectFileDocumentSchema = z.object({
  formatVersion: z.literal(PROJECT_FILE_FORMAT_VERSION),
  project: projectSchema,
});

/** The same as now. The version only went up because older apps don't know the newest devices and drum kits. */
const legacyV12To18ProjectFileDocumentSchema = projectFileDocumentSchema.extend({
  formatVersion: z.literal([
    LEGACY_PROJECT_FILE_FORMAT_VERSION_V12,
    LEGACY_PROJECT_FILE_FORMAT_VERSION_V13,
    LEGACY_PROJECT_FILE_FORMAT_VERSION_V14,
    LEGACY_PROJECT_FILE_FORMAT_VERSION_V15,
    LEGACY_PROJECT_FILE_FORMAT_VERSION_V16,
    LEGACY_PROJECT_FILE_FORMAT_VERSION_V17,
    LEGACY_PROJECT_FILE_FORMAT_VERSION_V18,
  ]),
});

const legacyV3ProjectFileDocumentSchema = z.object({
  formatVersion: z.literal(LEGACY_PROJECT_FILE_FORMAT_VERSION_V3),
  project: v3ProjectSchema,
});

const legacyV2ProjectFileDocumentSchema = z.object({
  formatVersion: z.literal(LEGACY_PROJECT_FILE_FORMAT_VERSION_V2),
  project: legacyProjectSchema,
});

const legacyV1ProjectFileDocumentSchema = z.object({
  formatVersion: z.literal(LEGACY_PROJECT_FILE_FORMAT_VERSION_V1),
  project: legacyProjectSchema,
});

const legacyV4ProjectFileDocumentSchema = z.object({
  formatVersion: z.literal(LEGACY_PROJECT_FILE_FORMAT_VERSION_V4),
  project: legacyV4ProjectSchema,
});

const legacyV5ProjectFileDocumentSchema = z.object({
  formatVersion: z.literal(LEGACY_PROJECT_FILE_FORMAT_VERSION_V5),
  project: legacyV5ProjectSchema,
});

const legacyV6ProjectFileDocumentSchema = z.object({
  formatVersion: z.literal(LEGACY_PROJECT_FILE_FORMAT_VERSION_V6),
  project: legacyV6ProjectSchema,
});

const legacyV7ProjectFileDocumentSchema = z.object({
  formatVersion: z.literal(LEGACY_PROJECT_FILE_FORMAT_VERSION_V7),
  project: legacyV7ProjectSchema,
});

const legacyV8ProjectFileDocumentSchema = z.object({
  formatVersion: z.literal(LEGACY_PROJECT_FILE_FORMAT_VERSION_V8),
  project: legacyV8ProjectSchema,
});

type LegacyProject = z.infer<typeof legacyProjectSchema>;
type V3Project = z.infer<typeof v3ProjectSchema>;
type LegacyV4Project = z.infer<typeof legacyV4ProjectSchema>;
type LegacyV5Project = z.infer<typeof legacyV5ProjectSchema>;
type LegacyV6Project = z.infer<typeof legacyV6ProjectSchema>;
type LegacyV7Project = z.infer<typeof legacyV7ProjectSchema>;
type LegacyV8Project = z.infer<typeof legacyV8ProjectSchema>;
type LegacyV9Project = z.infer<typeof legacyV9ProjectSchema>;
type LegacyV10Project = z.infer<typeof legacyV10ProjectSchema>;
type LegacyV11Project = z.infer<typeof legacyV11ProjectSchema>;

function canonicalizeAudioClipForV4<
  T extends {
    sourceOffsetBeats?: number;
    gain?: number;
    fadeInBeats?: number;
    fadeOutBeats?: number;
    fadeInOffsetBeats?: number;
    fadeOutOffsetBeats?: number;
    fadeOutAnchorBeats?: number;
  },
>(clip: T): T & {
  sourceOffsetBeats: number;
  gain: number;
  fadeInBeats: number;
  fadeOutBeats: number;
  fadeInOffsetBeats: number;
  fadeOutOffsetBeats: number;
  fadeOutAnchorBeats: number;
} {
  return {
    ...clip,
    sourceOffsetBeats: clip.sourceOffsetBeats ?? 0,
    gain: clip.gain ?? 1,
    fadeInBeats: clip.fadeInBeats ?? 0,
    fadeOutBeats: clip.fadeOutBeats ?? 0,
    fadeInOffsetBeats: clip.fadeInOffsetBeats ?? 0,
    fadeOutOffsetBeats: clip.fadeOutOffsetBeats ?? 0,
    fadeOutAnchorBeats: clip.fadeOutAnchorBeats ?? 0,
  };
}

function migrateLegacyProjectToV3(project: LegacyProject): V3Project {
  return {
    ...project,
    tracks: project.tracks.map((track) => {
      if (track.kind !== "audio") return track;
      return {
        ...track,
        clips: track.clips.map((clip) => ({
          ...clip,
          sourceOffsetBeats: 0,
        })),
      };
    }),
  };
}

type PreV5Project = Omit<LegacyV5Project, "tracks"> & {
  tracks: Array<z.infer<typeof legacyMidiTrackSchema> | z.infer<typeof v5AudioTrackSchema>>;
};

function migrateProjectToV4(project: V3Project | LegacyV4Project): PreV5Project {
  return {
    ...project,
    tracks: project.tracks.map((track) => {
      if (track.kind !== "audio") return track;
      return {
        ...track,
        clips: track.clips.map((clip) => canonicalizeAudioClipForV4(clip)),
      };
    }),
  };
}

function migrateProjectToV5(project: PreV5Project): LegacyV5Project {
  return {
    ...project,
    tracks: project.tracks.map((track) => {
      if (track.kind !== "midi") return track;
      return {
        ...track,
        instrumentId: defaultInstrumentIdForTrackName(track.name),
      };
    }),
  };
}

function migrateProjectToV6(project: LegacyV5Project): LegacyV6Project {
  return {
    ...project,
    masterVolume: 1,
    tracks: project.tracks.map((track) => ({
      ...track,
      pan: 0,
    })),
  };
}

function migrateProjectToV7(project: LegacyV6Project): LegacyV7Project {
  return project;
}

function migrateProjectToV8(project: LegacyV7Project): LegacyV8Project {
  return project;
}

function migrateProjectToV9(project: LegacyV8Project): LegacyV9Project {
  return project;
}

function migrateProjectToV10(project: LegacyV9Project): LegacyV10Project {
  return {
    ...project,
    tracks: project.tracks.map((track) => ({
      ...track,
      inserts: DEFAULT_LEGACY_TRACK_INSERTS,
    })),
  };
}

function migrateProjectToV11(project: LegacyV10Project): LegacyV11Project {
  return {
    ...project,
    masterInserts: [],
    masterAutomation: [],
    groups: [],
    sharedEffects: [],
    tracks: project.tracks.map((track) => ({
      ...track,
      automation: [],
    })),
  };
}

function migrateProjectToV12(project: LegacyV11Project): z.infer<typeof projectSchema> {
  return {
    ...project,
    tracks: project.tracks.map((track) => ({
      ...track,
      inserts: [...migrateLegacyTrackInserts(track.inserts)],
    })),
  };
}

function canonicalizeProjectForSave(project: Project): Project {
  return {
    ...project,
    masterInserts: cloneTrackInserts(project.masterInserts),
    masterAutomation: cloneTrackAutomation(project.masterAutomation),
    groups: project.groups.map((group) => ({
      ...group,
      inserts: cloneTrackInserts(group.inserts),
      automation: cloneTrackAutomation(group.automation),
    })),
    sharedEffects: project.sharedEffects.map((effect) => ({
      ...effect,
      inserts: cloneTrackInserts(effect.inserts),
    })),
    tracks: project.tracks.map((track) => {
      const inserts = cloneTrackInserts(track.inserts);
      const automation = cloneTrackAutomation(track.automation);
      if (track.kind === "audio") {
        return {
          ...track,
          inserts,
          automation,
          clips: track.clips.map((clip) => canonicalizeAudioClipForV4(clip)),
        };
      }
      return {
        ...track,
        inserts,
        automation,
        instrumentId: track.instrumentId,
      };
    }),
  };
}

export type ProjectFileDocument = z.infer<typeof projectFileDocumentSchema>;

function upgradeV11Project(project: LegacyV11Project) {
  return projectFileDocumentSchema.safeParse({
    formatVersion: PROJECT_FILE_FORMAT_VERSION,
    project: migrateProjectToV12(project),
  });
}

export function safeParseProjectFile(body: unknown) {
  const current = projectFileDocumentSchema.safeParse(body);
  if (current.success) return current;

  const legacyV12To18 = legacyV12To18ProjectFileDocumentSchema.safeParse(body);
  if (legacyV12To18.success) {
    return projectFileDocumentSchema.safeParse({
      ...legacyV12To18.data,
      formatVersion: PROJECT_FILE_FORMAT_VERSION,
    });
  }

  const legacyV11 = legacyV11ProjectFileDocumentSchema.safeParse(body);
  if (legacyV11.success) return upgradeV11Project(legacyV11.data.project);

  const legacyV10 = legacyV10ProjectFileDocumentSchema.safeParse(body);
  if (legacyV10.success) {
    return upgradeV11Project(
      migrateProjectToV11(legacyV10.data.project),
    );
  }

  const legacyV9 = legacyV9ProjectFileDocumentSchema.safeParse(body);
  if (legacyV9.success) {
    return upgradeV11Project(
      migrateProjectToV11(migrateProjectToV10(legacyV9.data.project)),
    );
  }

  const legacyV8 = legacyV8ProjectFileDocumentSchema.safeParse(body);
  if (legacyV8.success) {
    return upgradeV11Project(
      migrateProjectToV11(
        migrateProjectToV10(
          migrateProjectToV9(legacyV8.data.project),
        ),
      ),
    );
  }

  const legacyV7 = legacyV7ProjectFileDocumentSchema.safeParse(body);
  if (legacyV7.success) {
    return upgradeV11Project(
      migrateProjectToV11(
        migrateProjectToV10(
          migrateProjectToV9(
            migrateProjectToV8(legacyV7.data.project),
          ),
        ),
      ),
    );
  }

  const legacyV6 = legacyV6ProjectFileDocumentSchema.safeParse(body);
  if (legacyV6.success) {
    return upgradeV11Project(
      migrateProjectToV11(
        migrateProjectToV10(
          migrateProjectToV9(
            migrateProjectToV8(migrateProjectToV7(legacyV6.data.project)),
          ),
        ),
      ),
    );
  }

  const legacyV5 = legacyV5ProjectFileDocumentSchema.safeParse(body);
  if (legacyV5.success) {
    return upgradeV11Project(
      migrateProjectToV11(
        migrateProjectToV10(
          migrateProjectToV9(
            migrateProjectToV8(
              migrateProjectToV7(migrateProjectToV6(legacyV5.data.project)),
            ),
          ),
        ),
      ),
    );
  }

  const legacyV4 = legacyV4ProjectFileDocumentSchema.safeParse(body);
  if (legacyV4.success) {
    return upgradeV11Project(
      migrateProjectToV11(
        migrateProjectToV10(
          migrateProjectToV9(
            migrateProjectToV8(
              migrateProjectToV7(
                migrateProjectToV6(migrateProjectToV5(migrateProjectToV4(legacyV4.data.project))),
              ),
            ),
          ),
        ),
      ),
    );
  }

  const legacyV3 = legacyV3ProjectFileDocumentSchema.safeParse(body);
  if (legacyV3.success) {
    return upgradeV11Project(
      migrateProjectToV11(
        migrateProjectToV10(
          migrateProjectToV9(
            migrateProjectToV8(
              migrateProjectToV7(
                migrateProjectToV6(migrateProjectToV5(migrateProjectToV4(legacyV3.data.project))),
              ),
            ),
          ),
        ),
      ),
    );
  }

  const legacyV2 = legacyV2ProjectFileDocumentSchema.safeParse(body);
  if (legacyV2.success) {
    return upgradeV11Project(
      migrateProjectToV11(
        migrateProjectToV10(
          migrateProjectToV9(
            migrateProjectToV8(
              migrateProjectToV7(
                migrateProjectToV6(
                  migrateProjectToV5(
                    migrateProjectToV4(migrateLegacyProjectToV3(legacyV2.data.project)),
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }

  const legacyV1 = legacyV1ProjectFileDocumentSchema.safeParse(body);
  if (legacyV1.success) {
    return upgradeV11Project(
      migrateProjectToV11(
        migrateProjectToV10(
          migrateProjectToV9(
            migrateProjectToV8(
              migrateProjectToV7(
                migrateProjectToV6(
                  migrateProjectToV5(
                    migrateProjectToV4(migrateLegacyProjectToV3(legacyV1.data.project)),
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }

  return current;
}

export function parseProjectFile(body: unknown): ProjectFileDocument {
  const parsed = safeParseProjectFile(body);
  if (parsed.success) return parsed.data;
  return projectFileDocumentSchema.parse(body);
}

export function createProjectFile(project: Project): ProjectFileDocument {
  return projectFileDocumentSchema.parse({
    formatVersion: PROJECT_FILE_FORMAT_VERSION,
    project: canonicalizeProjectForSave(project),
  });
}
