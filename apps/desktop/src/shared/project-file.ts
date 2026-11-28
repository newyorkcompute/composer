import { z } from "zod";
import type { Project } from "@/lib/project/types";
import { NOTE_NAMES, SCALE_NAMES } from "./music-theory";
import {
  defaultInstrumentIdForTrackName,
  INSTRUMENT_IDS,
} from "./instruments";
import {
  credentialSafeElevenLabsAudioGenerationMetadataSchema,
  credentialSafeElevenLabsAudioGenerationMetadataV7Schema,
} from "./music-generation-provenance";
import { audioClipAlignmentSchema } from "./audio-clip-alignment";
import {
  cloneTrackInserts,
  createDefaultTrackInserts,
  trackInsertsSchema,
} from "./track-inserts";
import {
  cloneTrackAutomation,
  createDefaultTrackAutomation,
  trackAutomationSchema,
} from "./track-automation";
import {
  cloneMeterMap,
  cloneTempoMap,
  createDefaultMeterMap,
  createDefaultTempoMap,
  meterMapSchema,
  tempoMapSchema,
} from "./tempo-meter-map";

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

const v11TrackBaseSchema = trackBaseSchema.extend({
  automation: trackAutomationSchema,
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

export const midiTrackSchema = v11TrackBaseSchema.extend({
  kind: z.literal("midi"),
  clips: z.array(midiClipSchema).max(1024),
  instrumentId: instrumentIdSchema,
});

const legacyV9MidiTrackSchema = legacyV9TrackBaseSchema.extend({
  kind: z.literal("midi"),
  clips: z.array(midiClipSchema).max(1024),
  instrumentId: instrumentIdSchema,
});

export const audioTrackSchema = v11TrackBaseSchema.extend({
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
  tracks: z.array(trackSchema).max(256),
  sections: z.array(sectionSchema).max(256),
  selection: selectionSchema,
});

export const projectSchema = z
  .object({
    id: idSchema,
    name: nameSchema,
    tempo: z.number().finite().min(20).max(300),
    key: z.enum(NOTE_NAMES),
    scale: z.enum(SCALE_NAMES),
    timeSignature: timeSignatureSchema,
    tempoMap: tempoMapSchema,
    meterMap: meterMapSchema,
    lengthBars: z.number().int().min(1).max(10_000),
    masterVolume: z.number().finite().min(0).max(1),
    tracks: z.array(trackSchema).max(256),
    sections: z.array(sectionSchema).max(256),
    selection: selectionSchema,
  })
  .superRefine((project, ctx) => {
    const originTempo = project.tempoMap[0]?.bpm;
    if (originTempo !== undefined && originTempo !== project.tempo) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "project.tempo must match tempoMap origin bpm",
        path: ["tempo"],
      });
    }
    const originMeter = project.meterMap[0]?.timeSignature;
    if (
      originMeter &&
      (originMeter.beatsPerBar !== project.timeSignature.beatsPerBar ||
        originMeter.beatUnit !== project.timeSignature.beatUnit)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "project.timeSignature must match meterMap origin",
        path: ["timeSignature"],
      });
    }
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

type LegacyProject = z.infer<typeof legacyProjectSchema>;
type V3Project = z.infer<typeof v3ProjectSchema>;
type LegacyV4Project = z.infer<typeof legacyV4ProjectSchema>;
type LegacyV5Project = z.infer<typeof legacyV5ProjectSchema>;
type LegacyV6Project = z.infer<typeof legacyV6ProjectSchema>;
type LegacyV7Project = z.infer<typeof legacyV7ProjectSchema>;
type LegacyV8Project = z.infer<typeof legacyV8ProjectSchema>;
type LegacyV9Project = z.infer<typeof legacyV9ProjectSchema>;
type LegacyV10Project = z.infer<typeof legacyV10ProjectSchema>;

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
      inserts: createDefaultTrackInserts(),
    })),
  };
}

type LegacyV11Project = z.infer<typeof legacyV11ProjectSchema>;

function migrateProjectToV11(project: LegacyV10Project): LegacyV11Project {
  return {
    ...project,
    tracks: project.tracks.map((track) => ({
      ...track,
      automation: createDefaultTrackAutomation(),
    })) as LegacyV11Project["tracks"],
  };
}

function migrateProjectToV12(project: LegacyV11Project): z.infer<typeof projectSchema> {
  const tempoMap = createDefaultTempoMap(project.tempo, () => "legacy-tempo-origin");
  const meterMap = createDefaultMeterMap(
    project.timeSignature,
    () => "legacy-meter-origin",
  );
  return {
    ...project,
    tempoMap: tempoMap.map((point) => ({ ...point })),
    meterMap: meterMap.map((point) => ({
      ...point,
      timeSignature: { ...point.timeSignature },
    })),
  };
}

function canonicalizeProjectForSave(project: Project): Project {
  return {
    ...project,
    tempoMap: cloneTempoMap(project.tempoMap),
    meterMap: cloneMeterMap(project.meterMap),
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

export function safeParseProjectFile(body: unknown) {
  const current = projectFileDocumentSchema.safeParse(body);
  if (current.success) return current;

  const legacyV11 = legacyV11ProjectFileDocumentSchema.safeParse(body);
  if (legacyV11.success) {
    return projectFileDocumentSchema.safeParse({
      formatVersion: PROJECT_FILE_FORMAT_VERSION,
      project: migrateProjectToV12(legacyV11.data.project),
    });
  }

  const legacyV10 = legacyV10ProjectFileDocumentSchema.safeParse(body);
  if (legacyV10.success) {
    return projectFileDocumentSchema.safeParse({
      formatVersion: PROJECT_FILE_FORMAT_VERSION,
      project: migrateProjectToV12(migrateProjectToV11(legacyV10.data.project)),
    });
  }

  const legacyV9 = legacyV9ProjectFileDocumentSchema.safeParse(body);
  if (legacyV9.success) {
    return projectFileDocumentSchema.safeParse({
      formatVersion: PROJECT_FILE_FORMAT_VERSION,
      project: migrateProjectToV12(
        migrateProjectToV11(migrateProjectToV10(legacyV9.data.project)),
      ),
    });
  }

  const legacyV8 = legacyV8ProjectFileDocumentSchema.safeParse(body);
  if (legacyV8.success) {
    return projectFileDocumentSchema.safeParse({
      formatVersion: PROJECT_FILE_FORMAT_VERSION,
      project: migrateProjectToV12(
        migrateProjectToV11(
          migrateProjectToV10(
            migrateProjectToV9(legacyV8.data.project),
          ),
        ),
      ),
    });
  }

  const legacyV7 = legacyV7ProjectFileDocumentSchema.safeParse(body);
  if (legacyV7.success) {
    return projectFileDocumentSchema.safeParse({
      formatVersion: PROJECT_FILE_FORMAT_VERSION,
      project: migrateProjectToV12(
        migrateProjectToV11(
        migrateProjectToV10(
          migrateProjectToV9(
            migrateProjectToV8(legacyV7.data.project),
          ),
        ),
      ),
      ),
    });
  }

  const legacyV6 = legacyV6ProjectFileDocumentSchema.safeParse(body);
  if (legacyV6.success) {
    return projectFileDocumentSchema.safeParse({
      formatVersion: PROJECT_FILE_FORMAT_VERSION,
      project: migrateProjectToV12(
        migrateProjectToV11(
        migrateProjectToV10(
          migrateProjectToV9(
            migrateProjectToV8(migrateProjectToV7(legacyV6.data.project)),
          ),
        ),
      ),
      ),
    });
  }

  const legacyV5 = legacyV5ProjectFileDocumentSchema.safeParse(body);
  if (legacyV5.success) {
    return projectFileDocumentSchema.safeParse({
      formatVersion: PROJECT_FILE_FORMAT_VERSION,
      project: migrateProjectToV12(
        migrateProjectToV11(
        migrateProjectToV10(
          migrateProjectToV9(
            migrateProjectToV8(
              migrateProjectToV7(migrateProjectToV6(legacyV5.data.project)),
            ),
          ),
        ),
      ),
      ),
    });
  }

  const legacyV4 = legacyV4ProjectFileDocumentSchema.safeParse(body);
  if (legacyV4.success) {
    return projectFileDocumentSchema.safeParse({
      formatVersion: PROJECT_FILE_FORMAT_VERSION,
      project: migrateProjectToV12(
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
      ),
    });
  }

  const legacyV3 = legacyV3ProjectFileDocumentSchema.safeParse(body);
  if (legacyV3.success) {
    return projectFileDocumentSchema.safeParse({
      formatVersion: PROJECT_FILE_FORMAT_VERSION,
      project: migrateProjectToV12(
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
      ),
    });
  }

  const legacyV2 = legacyV2ProjectFileDocumentSchema.safeParse(body);
  if (legacyV2.success) {
    return projectFileDocumentSchema.safeParse({
      formatVersion: PROJECT_FILE_FORMAT_VERSION,
      project: migrateProjectToV12(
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
      ),
    });
  }

  const legacyV1 = legacyV1ProjectFileDocumentSchema.safeParse(body);
  if (legacyV1.success) {
    return projectFileDocumentSchema.safeParse({
      formatVersion: PROJECT_FILE_FORMAT_VERSION,
      project: migrateProjectToV12(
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
      ),
    });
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
