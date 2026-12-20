import { z } from "zod";
import {
  compositionPlanSchema,
  type CompositionPlan,
} from "./music-generation-schema";
import {
  MAX_DETAILED_STREAM_WAVEFORM_SAMPLES,
  MAX_PROVIDER_ID_LENGTH,
  MAX_SONG_METADATA_DESCRIPTION_LENGTH,
  MAX_SONG_METADATA_GENRE_COUNT,
  MAX_SONG_METADATA_GENRE_LENGTH,
  MAX_SONG_METADATA_LANGUAGE_COUNT,
  MAX_SONG_METADATA_LANGUAGE_LENGTH,
  MAX_SONG_METADATA_TITLE_LENGTH,
  MAX_WORD_TIMESTAMP_COUNT,
} from "./music-detailed-stream-constants";

export { MAX_PROVIDER_ID_LENGTH, MAX_WORD_TIMESTAMP_COUNT };

const barSchema = z.number().int().min(0).max(100_000);

export const barRangeSchema = z
  .object({
    startBar: barSchema,
    endBar: barSchema,
  })
  .refine((range) => range.endBar > range.startBar, {
    message: "endBar must be greater than startBar",
  });

/** Stored on clips generated before the music_v2_5 rollout. */
export const ELEVENLABS_MUSIC_LEGACY_MODEL_ID = "music_v2" as const;
/** Current ElevenLabs music model for new generation and finetune training. */
export const ELEVENLABS_MUSIC_MODEL_ID = "music_v2_5" as const;

export const elevenLabsMusicModelIdSchema = z.union([
  z.literal(ELEVENLABS_MUSIC_LEGACY_MODEL_ID),
  z.literal(ELEVENLABS_MUSIC_MODEL_ID),
]);

export type ElevenLabsMusicModelId = z.infer<typeof elevenLabsMusicModelIdSchema>;

export const ELEVENLABS_MUSIC_OUTPUT_FORMAT = "mp3_48000_192" as const;
export const ELEVENLABS_STEM_SEPARATION_OUTPUT_FORMAT =
  "mp3_44100_128" as const;

export const ELEVENLABS_MUSIC_OUTPUT_FORMATS = [
  ELEVENLABS_MUSIC_OUTPUT_FORMAT,
  ELEVENLABS_STEM_SEPARATION_OUTPUT_FORMAT,
] as const;

export const MAX_GENERATION_PROMPT_LENGTH = 1_600;
export const MAX_PROVIDER_PROMPT_LENGTH = 4_000;
export const MAX_FINETUNE_ID_LENGTH = 128;
export const MAX_CONDITIONING_REFERENCE_ID_LENGTH = 128;
export const MAX_WORD_TIMESTAMP_TEXT_LENGTH = 200;
export const MAX_RIGHTS_NOTICE_VERSION_LENGTH = 32;

const CREDENTIAL_LIKE_KEY_PATTERN =
  /^(api[_-]?key|authorization|xi-api-key|bearer|token|secret|password)$/i;

const providerIdSchema = z.string().trim().min(1).max(MAX_PROVIDER_ID_LENGTH);
const clientRequestIdSchema = z.string().uuid();

export const generationModeSchema = z.enum([
  "prompt",
  "compositionPlan",
  "inpaint",
  "referenceConditioning",
  "stemSeparation",
]);

export const conditioningReferenceStrengthSchema = z.enum([
  "low",
  "medium",
  "high",
  "xhigh",
]);

export type ConditioningReferenceStrength = z.infer<
  typeof conditioningReferenceStrengthSchema
>;

export const c2paStatusSchema = z.enum([
  "none",
  "pending",
  "signed",
  "failed",
]);

export const rightsNoticeStatusSchema = z.enum([
  "acknowledged",
  "pending",
]);

const millisecondRangeSchema = z
  .object({
    startMs: z.number().int().min(0).max(600_000),
    endMs: z.number().int().min(0).max(600_000),
  })
  .strict()
  .refine((range) => range.endMs > range.startMs, {
    message: "endMs must be greater than startMs",
  });

export const wordTimestampSchema = z
  .object({
    word: z.string().trim().min(1).max(MAX_WORD_TIMESTAMP_TEXT_LENGTH),
    startMs: z.number().int().min(0).max(600_000),
    endMs: z.number().int().min(0).max(600_000),
  })
  .strict()
  .refine((timestamp) => timestamp.endMs > timestamp.startMs, {
    message: "endMs must be greater than startMs",
  });

export type WordTimestamp = z.infer<typeof wordTimestampSchema>;

export const songMetadataSchema = z
  .object({
    title: z.string().trim().min(1).max(MAX_SONG_METADATA_TITLE_LENGTH).optional(),
    description: z
      .string()
      .trim()
      .min(1)
      .max(MAX_SONG_METADATA_DESCRIPTION_LENGTH)
      .optional(),
    genres: z
      .array(z.string().trim().min(1).max(MAX_SONG_METADATA_GENRE_LENGTH))
      .max(MAX_SONG_METADATA_GENRE_COUNT)
      .optional(),
    languages: z
      .array(z.string().trim().min(1).max(MAX_SONG_METADATA_LANGUAGE_LENGTH))
      .max(MAX_SONG_METADATA_LANGUAGE_COUNT)
      .optional(),
    explicit: z.boolean().optional(),
  })
  .strict();

export type SongMetadata = z.infer<typeof songMetadataSchema>;

export const waveformVisualSchema = z
  .array(z.number().finite())
  .max(MAX_DETAILED_STREAM_WAVEFORM_SAMPLES);

export const MUSIC_LENGTH_MS_MAX = 600_000;
export const MUSIC_LENGTH_MS_GENERATION_MIN = 3_000;
export const MUSIC_LENGTH_MS_STEM_SEPARATION_MIN = 1;

const elevenLabsAudioGenerationMetadataCoreSchema = z
  .object({
    provider: z.literal("elevenlabs"),
    modelId: elevenLabsMusicModelIdSchema,
    prompt: z.string().trim().min(1).max(MAX_GENERATION_PROMPT_LENGTH),
    generatedAt: z.string().datetime(),
    barRange: barRangeSchema,
    outputFormat: z.enum(ELEVENLABS_MUSIC_OUTPUT_FORMATS),
  })
  .strict();

export const elevenLabsAudioGenerationMetadataV7Schema =
  elevenLabsAudioGenerationMetadataCoreSchema
    .extend({
      musicLengthMs: z
        .number()
        .int()
        .min(MUSIC_LENGTH_MS_GENERATION_MIN)
        .max(MUSIC_LENGTH_MS_MAX),
    })
    .strict();

export type ElevenLabsAudioGenerationMetadataV7 = z.infer<
  typeof elevenLabsAudioGenerationMetadataV7Schema
>;

const elevenLabsAudioGenerationMetadataV8FieldsSchema = z
  .object({
    generationMode: generationModeSchema.optional(),
    providerPrompt: z
      .string()
      .trim()
      .min(1)
      .max(MAX_PROVIDER_PROMPT_LENGTH)
      .optional(),
    submittedCompositionPlan: compositionPlanSchema.optional(),
    providerCompositionPlan: compositionPlanSchema.optional(),
    songMetadata: songMetadataSchema.optional(),
    waveformVisual: waveformVisualSchema.optional(),
    providerSongId: providerIdSchema.optional(),
    streamProviderSongId: providerIdSchema.optional(),
    providerSongIdConflict: z.literal(true).optional(),
    sourceProviderSongId: providerIdSchema.optional(),
    providerRequestId: providerIdSchema.optional(),
    providerTraceId: providerIdSchema.optional(),
    clientRequestId: clientRequestIdSchema.optional(),
    seed: z.number().int().min(0).max(2_147_483_647).optional(),
    finetuneId: z
      .string()
      .trim()
      .min(1)
      .max(MAX_FINETUNE_ID_LENGTH)
      .optional(),
    finetuneStrength: z.number().finite().min(0).max(1).optional(),
    conditioningReference: z
      .object({
        identity: z
          .string()
          .trim()
          .min(1)
          .max(MAX_CONDITIONING_REFERENCE_ID_LENGTH),
        rangeMs: millisecondRangeSchema.optional(),
        strength: conditioningReferenceStrengthSchema.optional(),
      })
      .strict()
      .optional(),
    c2pa: z
      .object({
        requested: z.boolean(),
        status: c2paStatusSchema.optional(),
      })
      .strict()
      .optional(),
    wordTimestamps: z
      .array(wordTimestampSchema)
      .max(MAX_WORD_TIMESTAMP_COUNT)
      .optional(),
    rightsNotice: z
      .object({
        version: z
          .string()
          .trim()
          .min(1)
          .max(MAX_RIGHTS_NOTICE_VERSION_LENGTH),
        status: rightsNoticeStatusSchema.optional(),
      })
      .strict()
      .optional(),
    stemLabel: z.string().trim().min(1).max(64).optional(),
    sourceClipId: providerIdSchema.optional(),
  })
  .strict();

function refineGenerationModeInvariants(
  metadata: {
    generationMode?: z.infer<typeof generationModeSchema>;
    providerPrompt?: string;
    submittedCompositionPlan?: CompositionPlan;
    sourceProviderSongId?: string;
    stemLabel?: string;
    c2pa?: { requested: boolean; status?: z.infer<typeof c2paStatusSchema> };
  },
  ctx: z.RefinementCtx,
): void {
  if (metadata.generationMode === "prompt" && !metadata.providerPrompt) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["providerPrompt"],
      message:
        "providerPrompt is required when generationMode is prompt.",
    });
  }
  if (
    metadata.generationMode === "compositionPlan" &&
    !metadata.submittedCompositionPlan
  ) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["submittedCompositionPlan"],
      message:
        "submittedCompositionPlan is required when generationMode is compositionPlan.",
    });
  }
  if (
    metadata.generationMode === "inpaint" &&
    !metadata.submittedCompositionPlan
  ) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["submittedCompositionPlan"],
      message:
        "submittedCompositionPlan is required when generationMode is inpaint.",
    });
  }
  if (
    metadata.generationMode === "referenceConditioning" &&
    !metadata.submittedCompositionPlan
  ) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["submittedCompositionPlan"],
      message:
        "submittedCompositionPlan is required when generationMode is referenceConditioning.",
    });
  }
  if (metadata.generationMode === "stemSeparation" && !metadata.stemLabel) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["stemLabel"],
      message: "stemLabel is required when generationMode is stemSeparation.",
    });
  }
  if (
    metadata.c2pa?.requested === false &&
    metadata.c2pa.status &&
    (metadata.c2pa.status === "pending" || metadata.c2pa.status === "signed")
  ) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["c2pa", "status"],
      message:
        "c2pa status cannot be pending or signed when C2PA was not requested.",
    });
  }
}

function refineMusicLengthMs(
  metadata: {
    generationMode?: z.infer<typeof generationModeSchema>;
    musicLengthMs: number;
  },
  ctx: z.RefinementCtx,
): void {
  const minMs =
    metadata.generationMode === "stemSeparation"
      ? MUSIC_LENGTH_MS_STEM_SEPARATION_MIN
      : MUSIC_LENGTH_MS_GENERATION_MIN;
  if (metadata.musicLengthMs < minMs) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["musicLengthMs"],
      message: `musicLengthMs must be at least ${minMs}.`,
    });
  }
}

function refineFinetunePairing(
  metadata: {
    finetuneId?: string;
    finetuneStrength?: number;
  },
  ctx: z.RefinementCtx,
): void {
  const hasId = metadata.finetuneId !== undefined;
  const hasStrength = metadata.finetuneStrength !== undefined;
  if (hasId !== hasStrength) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: hasId ? ["finetuneStrength"] : ["finetuneId"],
      message:
        "finetuneId and finetuneStrength must both be present or both be omitted.",
    });
  }
}

export const elevenLabsAudioGenerationMetadataSchema =
  elevenLabsAudioGenerationMetadataCoreSchema
    .extend({
      musicLengthMs: z.number().int().min(1).max(MUSIC_LENGTH_MS_MAX),
      ...elevenLabsAudioGenerationMetadataV8FieldsSchema.shape,
    })
    .strict()
    .superRefine((metadata, ctx) => {
      refineGenerationModeInvariants(metadata, ctx);
      refineMusicLengthMs(metadata, ctx);
      refineFinetunePairing(metadata, ctx);
    });

export type ElevenLabsAudioGenerationMetadata = z.infer<
  typeof elevenLabsAudioGenerationMetadataSchema
>;

export type MusicGenerationMode = z.infer<typeof generationModeSchema>;

export const musicGenerationSuccessMetadataSchema = z
  .object({
    clientRequestId: clientRequestIdSchema,
    generationMode: generationModeSchema,
    providerPrompt: z
      .string()
      .trim()
      .min(1)
      .max(MAX_PROVIDER_PROMPT_LENGTH)
      .optional(),
    submittedCompositionPlan: compositionPlanSchema.optional(),
    providerCompositionPlan: compositionPlanSchema.optional(),
    songMetadata: songMetadataSchema.optional(),
    wordTimestamps: z
      .array(wordTimestampSchema)
      .max(MAX_WORD_TIMESTAMP_COUNT)
      .optional(),
    waveformVisual: waveformVisualSchema.optional(),
    providerRequestId: providerIdSchema.optional(),
    providerTraceId: providerIdSchema.optional(),
    providerSongId: providerIdSchema.optional(),
    streamProviderSongId: providerIdSchema.optional(),
    providerSongIdConflict: z.literal(true).optional(),
    sourceProviderSongId: providerIdSchema.optional(),
    finetuneId: z
      .string()
      .trim()
      .min(1)
      .max(MAX_FINETUNE_ID_LENGTH)
      .optional(),
    finetuneStrength: z.number().finite().min(0).max(1).optional(),
    stemLabel: z.string().trim().min(1).max(64).optional(),
  })
  .strict()
  .superRefine((metadata, ctx) => {
    if (metadata.generationMode === "prompt" && !metadata.providerPrompt) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["providerPrompt"],
        message:
          "providerPrompt is required when generationMode is prompt.",
      });
    }
    if (
      metadata.generationMode === "compositionPlan" &&
      !metadata.submittedCompositionPlan
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["submittedCompositionPlan"],
        message:
          "submittedCompositionPlan is required when generationMode is compositionPlan.",
      });
    }
    if (
      metadata.generationMode === "inpaint" &&
      !metadata.submittedCompositionPlan
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["submittedCompositionPlan"],
        message:
          "submittedCompositionPlan is required when generationMode is inpaint.",
      });
    }
    if (
      metadata.generationMode === "referenceConditioning" &&
      !metadata.submittedCompositionPlan
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["submittedCompositionPlan"],
        message:
          "submittedCompositionPlan is required when generationMode is referenceConditioning.",
      });
    }
    if (metadata.generationMode === "stemSeparation" && !metadata.stemLabel) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["stemLabel"],
        message: "stemLabel is required when generationMode is stemSeparation.",
      });
    }
    refineFinetunePairing(metadata, ctx);
  });

export type MusicGenerationSuccessMetadata = z.infer<
  typeof musicGenerationSuccessMetadataSchema
>;

const credentialSafeRawInputSchema = z.unknown().superRefine((value, ctx) => {
  if (containsCredentialLikeKey(value)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "Credential-like fields are not allowed in generation metadata.",
    });
  }
});

function credentialSafePipe<T extends z.ZodTypeAny>(schema: T) {
  return credentialSafeRawInputSchema.pipe(schema);
}

export const credentialSafeElevenLabsAudioGenerationMetadataV7Schema =
  credentialSafePipe(elevenLabsAudioGenerationMetadataV7Schema);

export const credentialSafeElevenLabsAudioGenerationMetadataSchema =
  credentialSafePipe(elevenLabsAudioGenerationMetadataSchema);

export const credentialSafeMusicGenerationSuccessMetadataSchema =
  credentialSafePipe(musicGenerationSuccessMetadataSchema);

const PROVIDER_RESPONSE_HEADER_ALLOWLIST = [
  "request-id",
  "x-request-id",
  "x-trace-id",
  "trace-id",
  "song-id",
  "x-song-id",
] as const;

function sanitizeProviderId(value: string | null): string | undefined {
  if (!value) return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  return trimmed.slice(0, MAX_PROVIDER_ID_LENGTH);
}

export function extractMusicGenerationResponseMetadata(
  headers: Headers,
): Pick<
  MusicGenerationSuccessMetadata,
  "providerRequestId" | "providerTraceId" | "providerSongId"
> {
  const providerRequestId =
    sanitizeProviderId(headers.get("request-id")) ??
    sanitizeProviderId(headers.get("x-request-id"));
  const providerTraceId =
    sanitizeProviderId(headers.get("x-trace-id")) ??
    sanitizeProviderId(headers.get("trace-id"));
  const providerSongId =
    sanitizeProviderId(headers.get("song-id")) ??
    sanitizeProviderId(headers.get("x-song-id"));

  return {
    ...(providerRequestId ? { providerRequestId } : {}),
    ...(providerTraceId ? { providerTraceId } : {}),
    ...(providerSongId ? { providerSongId } : {}),
  };
}

export function redactDisallowedProviderHeaders(
  headers: Headers,
): Record<string, string> {
  const allowlisted: Record<string, string> = {};
  for (const name of PROVIDER_RESPONSE_HEADER_ALLOWLIST) {
    const value = headers.get(name);
    if (!value) continue;
    const sanitized =
      name.includes("request") || name.includes("trace") || name.includes("song")
        ? sanitizeProviderId(value)
        : value.trim().slice(0, MAX_PROVIDER_ID_LENGTH);
    if (sanitized) {
      allowlisted[name] = sanitized;
    }
  }
  return allowlisted;
}

export function containsCredentialLikeKey(value: unknown): boolean {
  if (!value || typeof value !== "object") {
    return false;
  }
  if (Array.isArray(value)) {
    return value.some((entry) => containsCredentialLikeKey(entry));
  }
  for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
    if (CREDENTIAL_LIKE_KEY_PATTERN.test(key)) {
      return true;
    }
    if (containsCredentialLikeKey(nested)) {
      return true;
    }
  }
  return false;
}

export function parseElevenLabsAudioGenerationMetadata(
  value: unknown,
): ElevenLabsAudioGenerationMetadata {
  return credentialSafeElevenLabsAudioGenerationMetadataSchema.parse(value);
}

export function safeParseElevenLabsAudioGenerationMetadata(value: unknown) {
  return credentialSafeElevenLabsAudioGenerationMetadataSchema.safeParse(value);
}

export function parseMusicGenerationSuccessMetadata(
  value: unknown,
): MusicGenerationSuccessMetadata {
  return credentialSafeMusicGenerationSuccessMetadataSchema.parse(value);
}

export interface BuildElevenLabsGenerationMetadataInput {
  userPrompt: string;
  barRange: z.infer<typeof barRangeSchema>;
  musicLengthMs: number;
  generatedAt?: string;
  success: MusicGenerationSuccessMetadata;
}

export function buildElevenLabsGenerationMetadata(
  input: BuildElevenLabsGenerationMetadataInput,
): ElevenLabsAudioGenerationMetadata {
  const metadata: ElevenLabsAudioGenerationMetadata = {
    provider: "elevenlabs",
    modelId: ELEVENLABS_MUSIC_MODEL_ID,
    prompt: input.userPrompt.trim(),
    generatedAt: input.generatedAt ?? new Date().toISOString(),
    musicLengthMs: input.musicLengthMs,
    barRange: input.barRange,
    outputFormat: ELEVENLABS_MUSIC_OUTPUT_FORMAT,
    generationMode: input.success.generationMode,
    clientRequestId: input.success.clientRequestId,
    ...(input.success.providerPrompt
      ? { providerPrompt: input.success.providerPrompt }
      : {}),
    ...(input.success.submittedCompositionPlan
      ? { submittedCompositionPlan: input.success.submittedCompositionPlan }
      : {}),
    ...(input.success.providerCompositionPlan
      ? { providerCompositionPlan: input.success.providerCompositionPlan }
      : {}),
    ...(input.success.songMetadata
      ? { songMetadata: input.success.songMetadata }
      : {}),
    ...(input.success.wordTimestamps
      ? { wordTimestamps: input.success.wordTimestamps }
      : {}),
    ...(input.success.waveformVisual
      ? { waveformVisual: input.success.waveformVisual }
      : {}),
    ...(input.success.providerRequestId
      ? { providerRequestId: input.success.providerRequestId }
      : {}),
    ...(input.success.providerTraceId
      ? { providerTraceId: input.success.providerTraceId }
      : {}),
    ...(input.success.providerSongId
      ? { providerSongId: input.success.providerSongId }
      : {}),
    ...(input.success.streamProviderSongId
      ? { streamProviderSongId: input.success.streamProviderSongId }
      : {}),
    ...(input.success.providerSongIdConflict
      ? { providerSongIdConflict: input.success.providerSongIdConflict }
      : {}),
    ...(input.success.sourceProviderSongId
      ? { sourceProviderSongId: input.success.sourceProviderSongId }
      : {}),
    ...(input.success.finetuneId && input.success.finetuneStrength !== undefined
      ? {
          finetuneId: input.success.finetuneId,
          finetuneStrength: input.success.finetuneStrength,
        }
      : {}),
    ...(input.success.stemLabel ? { stemLabel: input.success.stemLabel } : {}),
  };

  return parseElevenLabsAudioGenerationMetadata(metadata);
}

export function mergeGenerationSuccessMetadata(
  success: MusicGenerationSuccessMetadata,
  overrides: {
    providerPrompt?: string;
    submittedCompositionPlan?: CompositionPlan;
  },
): MusicGenerationSuccessMetadata {
  if (success.generationMode === "prompt") {
    return parseMusicGenerationSuccessMetadata({
      ...success,
      providerPrompt: overrides.providerPrompt ?? success.providerPrompt,
    });
  }

  if (
    success.generationMode === "compositionPlan" ||
    success.generationMode === "inpaint" ||
    success.generationMode === "referenceConditioning"
  ) {
    return parseMusicGenerationSuccessMetadata({
      ...success,
      submittedCompositionPlan:
        overrides.submittedCompositionPlan ?? success.submittedCompositionPlan,
    });
  }

  return parseMusicGenerationSuccessMetadata(success);
}

export function assembleClipGenerationMetadata(input: {
  userPrompt: string;
  barRange: z.infer<typeof barRangeSchema>;
  musicLengthMs: number;
  generatedAt?: string;
  success: MusicGenerationSuccessMetadata;
  providerPrompt?: string;
  compositionPlan?: CompositionPlan;
  sourceClipId?: string;
}): ElevenLabsAudioGenerationMetadata {
  const metadata = buildElevenLabsGenerationMetadata({
    userPrompt: input.userPrompt,
    barRange: input.barRange,
    musicLengthMs: input.musicLengthMs,
    generatedAt: input.generatedAt,
    success: mergeGenerationSuccessMetadata(input.success, {
      providerPrompt: input.providerPrompt,
      submittedCompositionPlan: input.compositionPlan,
    }),
  });
  if (!input.sourceClipId) {
    return metadata;
  }
  return parseElevenLabsAudioGenerationMetadata({
    ...metadata,
    sourceClipId: input.sourceClipId,
  });
}

export const ELEVENLABS_RIGHTS_NOTICE_VERSION = "elevenlabs-terms-v1";

export const ELEVENLABS_RIGHTS_NOTICE_TEXT =
  "Usage rights depend on your ElevenLabs plan and terms; Composer does not grant additional rights.";

export interface AudioProvenanceDisplayRow {
  label: string;
  value: string;
}

export interface AudioProvenanceDisplay {
  rows: AudioProvenanceDisplayRow[];
  rightsText: string;
  exportData: ElevenLabsAudioGenerationMetadata;
}

function formatGeneratedTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return date.toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

function formatBarRangeLabel(barRange: z.infer<typeof barRangeSchema>): string {
  return `Bars ${barRange.startBar + 1}–${barRange.endBar}`;
}

export function buildAudioProvenanceDisplay(
  metadata: ElevenLabsAudioGenerationMetadata,
): AudioProvenanceDisplay {
  const rows: AudioProvenanceDisplayRow[] = [
    { label: "User prompt", value: metadata.prompt },
  ];

  if (
    metadata.providerPrompt &&
    metadata.providerPrompt.trim() !== metadata.prompt.trim()
  ) {
    rows.push({
      label: "Provider prompt",
      value: metadata.providerPrompt,
    });
  }

  rows.push(
    {
      label: "Model / output",
      value: `${metadata.modelId} · ${metadata.outputFormat}`,
    },
    {
      label: "Generated",
      value: formatGeneratedTimestamp(metadata.generatedAt),
    },
    {
      label: "Requested duration",
      value: `${Math.round(metadata.musicLengthMs / 1000)}s · ${formatBarRangeLabel(metadata.barRange)}`,
    },
  );

  if (metadata.submittedCompositionPlan) {
    rows.push({
      label: "Plan sections",
      value: String(metadata.submittedCompositionPlan.chunks.length),
    });
  }

  if (metadata.providerCompositionPlan) {
    rows.push({
      label: "Provider plan sections",
      value: String(metadata.providerCompositionPlan.chunks.length),
    });
  }

  if (metadata.songMetadata?.title) {
    rows.push({
      label: "Song title",
      value: metadata.songMetadata.title,
    });
  }

  if (metadata.songMetadata?.genres && metadata.songMetadata.genres.length > 0) {
    rows.push({
      label: "Genres",
      value: metadata.songMetadata.genres.join(", "),
    });
  }

  if (
    metadata.songMetadata?.languages &&
    metadata.songMetadata.languages.length > 0
  ) {
    rows.push({
      label: "Languages",
      value: metadata.songMetadata.languages.join(", "),
    });
  }

  if (metadata.songMetadata?.explicit !== undefined) {
    rows.push({
      label: "Explicit",
      value: metadata.songMetadata.explicit ? "Yes" : "No",
    });
  }

  if (metadata.wordTimestamps && metadata.wordTimestamps.length > 0) {
    rows.push({
      label: "Word timestamps",
      value: String(metadata.wordTimestamps.length),
    });
  }

  if (metadata.waveformVisual && metadata.waveformVisual.length > 0) {
    rows.push({
      label: "Waveform samples",
      value: String(metadata.waveformVisual.length),
    });
  }

  if (metadata.providerRequestId) {
    rows.push({
      label: "Provider request ID",
      value: metadata.providerRequestId,
    });
  }

  if (metadata.providerTraceId) {
    rows.push({
      label: "Provider trace ID",
      value: metadata.providerTraceId,
    });
  }

  if (metadata.providerSongId) {
    rows.push({
      label: "Provider song ID",
      value: metadata.providerSongId,
    });
  }

  if (metadata.providerSongIdConflict) {
    rows.push({
      label: "Song ID note",
      value: metadata.streamProviderSongId
        ? `Header song ID differs from stream ID (${metadata.streamProviderSongId})`
        : "Header song ID differs from stream ID",
    });
  }

  if (metadata.clientRequestId) {
    rows.push({
      label: "Client request ID",
      value: metadata.clientRequestId,
    });
  }

  if (metadata.finetuneId) {
    rows.push({
      label: "Sound profile",
      value: metadata.finetuneStrength !== undefined
        ? `${metadata.finetuneId} · strength ${metadata.finetuneStrength.toFixed(2)}`
        : metadata.finetuneId,
    });
  }

  return {
    rows,
    rightsText: ELEVENLABS_RIGHTS_NOTICE_TEXT,
    exportData: metadata,
  };
}
