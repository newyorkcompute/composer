import { z } from "zod";
import type { Project } from "@/lib/project/types";
import { NOTE_NAMES, SCALE_NAMES } from "./music-theory";
import { INSTRUMENT_IDS } from "./instruments";
import {
  credentialSafeElevenLabsAudioGenerationMetadataSchema,
  credentialSafeElevenLabsAudioGenerationMetadataV7Schema,
} from "./music-generation-provenance";
import { audioClipAlignmentSchema } from "./audio-clip-alignment";
import { cloneTrackInserts, trackInsertsSchema } from "./track-inserts";
import { cloneTrackAutomation, trackAutomationSchema } from "./track-automation";
import {
  cloneTrackTakeFolders,
  trackTakeFoldersSchema,
} from "./take-folders";
import { canonicalizeAudioClipForV4, migrateProjectFromVersion } from "./project-file-migrations";

export const PROJECT_FILE_FORMAT_VERSION = 12 as const;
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

const idSchema = z.string().trim().min(1).max(128);
const nameSchema = z.string().trim().min(1).max(200);
const beatSchema = z.number().finite().min(0).max(1_000_000);
const barSchema = z.number().int().min(0).max(100_000);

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

export const barRangeSchema = z
  .object({
    startBar: barSchema,
    endBar: barSchema,
  })
  .refine((range) => range.endBar > range.startBar, {
    message: "endBar must be greater than startBar",
  });

export const selectionSchema = z.object({
  trackIds: z.array(idSchema).max(256),
  clipIds: z.array(idSchema).max(1024),
  noteIds: z.array(idSchema).max(4096),
  barRange: barRangeSchema.nullable(),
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
  durationBeats: beatSchema.min(0.001),
  velocity: z.number().int().min(1).max(127),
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
    notes: z.array(midiNoteSchema).max(10_000),
    locked: z.boolean(),
    color: persistedHexColorSchema.optional(),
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

export {
  credentialSafeElevenLabsAudioGenerationMetadataSchema,
  elevenLabsAudioGenerationMetadataSchema,
} from "./music-generation-provenance";

const legacyV7AudioClipSchema = v6AudioClipSchema.safeExtend({
  generationMetadata:
    credentialSafeElevenLabsAudioGenerationMetadataV7Schema.optional(),
});

const legacyV8AudioClipSchema = v6AudioClipSchema.safeExtend({
  generationMetadata:
    credentialSafeElevenLabsAudioGenerationMetadataSchema.optional(),
});

export const audioClipSchema = legacyV8AudioClipSchema
  .safeExtend({
    alignment: audioClipAlignmentSchema.optional(),
    color: persistedHexColorSchema.optional(),
    loopLengthBeats: beatSchema.min(0.001).optional(),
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

const legacyV10TrackBaseSchema = trackBaseSchema;

const legacyV11TrackBaseSchema = trackBaseSchema.extend({
  automation: trackAutomationSchema,
});

const v12TrackBaseSchema = legacyV11TrackBaseSchema.extend({
  takeFolders: trackTakeFoldersSchema,
});

const legacyV11MidiTrackSchema = legacyV11TrackBaseSchema.extend({
  kind: z.literal("midi"),
  clips: z.array(midiClipSchema).max(1024),
  instrumentId: instrumentIdSchema,
});

const legacyV11AudioTrackSchema = legacyV11TrackBaseSchema.extend({
  kind: z.literal("audio"),
  clips: z.array(audioClipSchema).max(1024),
});

const legacyV11TrackSchema = z.discriminatedUnion("kind", [
  legacyV11MidiTrackSchema,
  legacyV11AudioTrackSchema,
]);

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

export const midiTrackSchema = v12TrackBaseSchema.extend({
  kind: z.literal("midi"),
  clips: z.array(midiClipSchema).max(1024),
  instrumentId: instrumentIdSchema,
});

const legacyV9MidiTrackSchema = legacyV9TrackBaseSchema.extend({
  kind: z.literal("midi"),
  clips: z.array(midiClipSchema).max(1024),
  instrumentId: instrumentIdSchema,
});

export const audioTrackSchema = v12TrackBaseSchema.extend({
  kind: z.literal("audio"),
  clips: z.array(audioClipSchema).max(1024),
});

const legacyV9AudioTrackSchema = legacyV9TrackBaseSchema.extend({
  kind: z.literal("audio"),
  clips: z.array(audioClipSchema).max(1024),
});

export const trackSchema = z.discriminatedUnion("kind", [
  midiTrackSchema,
  audioTrackSchema,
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
  sections: z.array(sectionSchema).max(256),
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
  sections: z.array(sectionSchema).max(256),
  selection: selectionSchema,
});

const legacyV11ProjectSchema = z.object({
  id: idSchema,
  name: nameSchema,
  tempo: z.number().finite().min(20).max(300),
  key: z.enum(NOTE_NAMES),
  scale: z.enum(SCALE_NAMES),
  timeSignature: timeSignatureSchema,
  lengthBars: z.number().int().min(1).max(10_000),
  masterVolume: z.number().finite().min(0).max(1),
  tracks: z.array(legacyV11TrackSchema).max(256),
  sections: z.array(sectionSchema).max(256),
  selection: selectionSchema,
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
  tracks: z.array(trackSchema).max(256),
  sections: z.array(sectionSchema).max(256),
  selection: selectionSchema,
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
  sections: z.array(sectionSchema).max(256),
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
  sections: z.array(sectionSchema).max(256),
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
  sections: z.array(sectionSchema).max(256),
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
  sections: z.array(sectionSchema).max(256),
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
  sections: z.array(sectionSchema).max(256),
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
  sections: z.array(sectionSchema).max(256),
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
  sections: z.array(sectionSchema).max(256),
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

function canonicalizeProjectForSave(project: Project): Project {
  return {
    ...project,
    tracks: project.tracks.map((track) => {
      const inserts = cloneTrackInserts(track.inserts);
      const automation = cloneTrackAutomation(track.automation);
      const takeFolders = cloneTrackTakeFolders(track.takeFolders);
      if (track.kind === "audio") {
        return {
          ...track,
          inserts,
          automation,
          takeFolders,
          clips: track.clips.map((clip) => canonicalizeAudioClipForV4(clip)),
        };
      }
      return {
        ...track,
        inserts,
        automation,
        takeFolders,
        instrumentId: track.instrumentId,
      };
    }),
  };
}

export type ProjectFileDocument = z.infer<typeof projectFileDocumentSchema>;

const LEGACY_PROJECT_FILE_DOCUMENT_SCHEMAS = [
  { version: LEGACY_PROJECT_FILE_FORMAT_VERSION_V11, schema: legacyV11ProjectFileDocumentSchema },
  { version: LEGACY_PROJECT_FILE_FORMAT_VERSION_V10, schema: legacyV10ProjectFileDocumentSchema },
  { version: LEGACY_PROJECT_FILE_FORMAT_VERSION_V9, schema: legacyV9ProjectFileDocumentSchema },
  { version: LEGACY_PROJECT_FILE_FORMAT_VERSION_V8, schema: legacyV8ProjectFileDocumentSchema },
  { version: LEGACY_PROJECT_FILE_FORMAT_VERSION_V7, schema: legacyV7ProjectFileDocumentSchema },
  { version: LEGACY_PROJECT_FILE_FORMAT_VERSION_V6, schema: legacyV6ProjectFileDocumentSchema },
  { version: LEGACY_PROJECT_FILE_FORMAT_VERSION_V5, schema: legacyV5ProjectFileDocumentSchema },
  { version: LEGACY_PROJECT_FILE_FORMAT_VERSION_V4, schema: legacyV4ProjectFileDocumentSchema },
  { version: LEGACY_PROJECT_FILE_FORMAT_VERSION_V3, schema: legacyV3ProjectFileDocumentSchema },
  { version: LEGACY_PROJECT_FILE_FORMAT_VERSION_V2, schema: legacyV2ProjectFileDocumentSchema },
  { version: LEGACY_PROJECT_FILE_FORMAT_VERSION_V1, schema: legacyV1ProjectFileDocumentSchema },
] as const;

export function safeParseProjectFile(body: unknown) {
  const current = projectFileDocumentSchema.safeParse(body);
  if (current.success) return current;

  for (const legacy of LEGACY_PROJECT_FILE_DOCUMENT_SCHEMAS) {
    const parsed = legacy.schema.safeParse(body);
    if (parsed.success) {
      return projectFileDocumentSchema.safeParse({
        formatVersion: PROJECT_FILE_FORMAT_VERSION,
        project: migrateProjectFromVersion(parsed.data.project, legacy.version),
      });
    }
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

export const createProjectFileDocument = createProjectFile;
