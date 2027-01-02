import { z } from "zod";
import {
  compositionPlanSchema,
  conditioningReferenceStrengthSchema,
  type CompositionPlan,
} from "./composition-plan";

/** Maximum length of provider-assigned song/request identifiers. */
export const MAX_PROVIDER_ID_LENGTH = 128;

/** Maximum word-timestamp entries per generation metadata payload. */
export const MAX_WORD_TIMESTAMP_COUNT = 3_000;

export const MAX_SONG_METADATA_TITLE_LENGTH = 200;
export const MAX_SONG_METADATA_DESCRIPTION_LENGTH = 2_000;
export const MAX_SONG_METADATA_GENRE_COUNT = 20;
export const MAX_SONG_METADATA_GENRE_LENGTH = 64;
export const MAX_SONG_METADATA_LANGUAGE_COUNT = 10;
export const MAX_SONG_METADATA_LANGUAGE_LENGTH = 32;

export const MAX_LYRICS_LENGTH = 4_000;

export const barSchema = z.number().int().min(0).max(100_000);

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

/** Each section under its name, such as `[Verse]`. */
export const lyricsSchema = z.string().trim().min(1).max(MAX_LYRICS_LENGTH);
export const providerIdSchema = z.string().trim().min(1).max(MAX_PROVIDER_ID_LENGTH);
const clientRequestIdSchema = z.string().uuid();

export const generationModeSchema = z.enum([
  "prompt",
  "compositionPlan",
  "inpaint",
  "referenceConditioning",
  "stemSeparation",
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
    /** No longer written, but songs saved before still have it: 4 numbers a second. */
    waveformVisual: z.array(z.number().finite()).max(2_400).optional(),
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

export const lyriaMusicModelIdSchema = z.union([
  z.literal("lyria-4"),
  z.literal("lyria-3-clip-preview"),
]);

export const LYRIA_MUSIC_OUTPUT_FORMATS = ["audio/mpeg", "audio/wav"] as const;

export const lyriaAudioGenerationMetadataSchema = z
  .object({
    provider: z.literal("lyria"),
    modelId: lyriaMusicModelIdSchema,
    prompt: z.string().trim().min(1).max(MAX_GENERATION_PROMPT_LENGTH),
    generatedAt: z.string().datetime(),
    barRange: barRangeSchema,
    musicLengthMs: z.number().int().min(1).max(MUSIC_LENGTH_MS_MAX),
    outputFormat: z.enum(LYRIA_MUSIC_OUTPUT_FORMATS),
    generationMode: generationModeSchema.optional(),
    providerPrompt: z
      .string()
      .trim()
      .min(1)
      .max(MAX_PROVIDER_PROMPT_LENGTH)
      .optional(),
    providerSongId: providerIdSchema.optional(),
    sourceProviderSongId: providerIdSchema.optional(),
    providerRequestId: providerIdSchema.optional(),
    clientRequestId: clientRequestIdSchema.optional(),
    sourceClipId: providerIdSchema.optional(),
    lyrics: lyricsSchema.optional(),
  })
  .strict();

export type LyriaAudioGenerationMetadata = z.infer<
  typeof lyriaAudioGenerationMetadataSchema
>;

export const aceMusicModelIdSchema = z.literal("acemusic1.1-preview");

/** Of ACE Music, Mureka and Codex. */
const SONG_OUTPUT_FORMATS = ["audio/flac", "audio/mpeg", "audio/wav"] as const;

export const aceMusicAudioGenerationMetadataSchema = lyriaAudioGenerationMetadataSchema
  .extend({
    provider: z.literal("acemusic"),
    modelId: aceMusicModelIdSchema,
    outputFormat: z.enum(SONG_OUTPUT_FORMATS),
  })
  .strict();

/** V9.6 writes songs, and V8 parts that go with one. */
export const murekaModelIdSchema = z.enum(["mureka-9.6", "mureka-8"]);

export const murekaAudioGenerationMetadataSchema = aceMusicAudioGenerationMetadataSchema
  .extend({
    provider: z.literal("mureka"),
    modelId: murekaModelIdSchema,
  })
  .strict();

export const codexSoundModelIdSchema = z.literal("chatgpt-sound");

export const codexAudioGenerationMetadataSchema = aceMusicAudioGenerationMetadataSchema
  .extend({
    provider: z.literal("codex"),
    modelId: codexSoundModelIdSchema,
  })
  .strict();

export const audioGenerationMetadataSchema = z.discriminatedUnion("provider", [
  elevenLabsAudioGenerationMetadataSchema,
  lyriaAudioGenerationMetadataSchema,
  aceMusicAudioGenerationMetadataSchema,
  murekaAudioGenerationMetadataSchema,
  codexAudioGenerationMetadataSchema,
]);

export type AudioGenerationMetadata = z.infer<
  typeof audioGenerationMetadataSchema
>;

export type MusicGenerationMode = z.infer<typeof generationModeSchema>;

export const musicGenerationSuccessMetadataSchema = z
  .object({
    clientRequestId: clientRequestIdSchema,
    generationMode: generationModeSchema,
    provider: z.enum(["elevenlabs", "lyria", "acemusic", "mureka", "codex"]).optional(),
    modelId: z
      .union([
        elevenLabsMusicModelIdSchema,
        lyriaMusicModelIdSchema,
        aceMusicModelIdSchema,
        murekaModelIdSchema,
        codexSoundModelIdSchema,
      ])
      .optional(),
    providerPrompt: z
      .string()
      .trim()
      .min(1)
      .max(MAX_PROVIDER_PROMPT_LENGTH)
      .optional(),
    /** The server sends this one to apps of any age, so it keeps its name. */
    lyriaOutputFormat: z.enum(LYRIA_MUSIC_OUTPUT_FORMATS).optional(),
    /** For ACE Music, Mureka and Codex, which the server does not offer. */
    outputFormat: z.enum(SONG_OUTPUT_FORMATS).optional(),
    lyrics: lyricsSchema.optional(),
    submittedCompositionPlan: compositionPlanSchema.optional(),
    providerCompositionPlan: compositionPlanSchema.optional(),
    songMetadata: songMetadataSchema.optional(),
    wordTimestamps: z
      .array(wordTimestampSchema)
      .max(MAX_WORD_TIMESTAMP_COUNT)
      .optional(),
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
      metadata.provider !== "lyria" &&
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
      metadata.provider !== "lyria" &&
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

export const credentialSafeAudioGenerationMetadataSchema = credentialSafePipe(
  audioGenerationMetadataSchema,
);

export const credentialSafeMusicGenerationSuccessMetadataSchema =
  credentialSafePipe(musicGenerationSuccessMetadataSchema);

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

export function parseAudioGenerationMetadata(
  value: unknown,
): AudioGenerationMetadata {
  return credentialSafeAudioGenerationMetadataSchema.parse(value);
}

export function isElevenLabsAudioGenerationMetadata(
  metadata: AudioGenerationMetadata | undefined,
): metadata is ElevenLabsAudioGenerationMetadata {
  return metadata?.provider === "elevenlabs";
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

export function buildLyriaGenerationMetadata(input: {
  userPrompt: string;
  barRange: z.infer<typeof barRangeSchema>;
  musicLengthMs: number;
  generatedAt?: string;
  success: MusicGenerationSuccessMetadata;
}): LyriaAudioGenerationMetadata {
  const modelId =
    input.success.modelId === "lyria-4" ||
    input.success.modelId === "lyria-3-clip-preview"
      ? input.success.modelId
      : "lyria-4";
  return parseAudioGenerationMetadata({
    provider: "lyria",
    modelId,
    prompt: input.userPrompt.trim(),
    generatedAt: input.generatedAt ?? new Date().toISOString(),
    musicLengthMs: input.musicLengthMs,
    barRange: input.barRange,
    outputFormat: input.success.lyriaOutputFormat ?? "audio/mpeg",
    generationMode: input.success.generationMode,
    clientRequestId: input.success.clientRequestId,
    ...(input.success.providerPrompt
      ? { providerPrompt: input.success.providerPrompt }
      : {}),
    ...(input.success.providerSongId
      ? { providerSongId: input.success.providerSongId }
      : {}),
    ...(input.success.sourceProviderSongId
      ? { sourceProviderSongId: input.success.sourceProviderSongId }
      : {}),
    ...(input.success.providerRequestId
      ? { providerRequestId: input.success.providerRequestId }
      : {}),
    ...(input.success.lyrics ? { lyrics: input.success.lyrics } : {}),
  }) as LyriaAudioGenerationMetadata;
}

/** For the services that only write new music. */
function buildSongGenerationMetadata({
  userPrompt,
  barRange,
  musicLengthMs,
  generatedAt = new Date().toISOString(),
  success: { provider, modelId, generationMode, clientRequestId, providerPrompt, providerRequestId, lyrics, outputFormat },
}: BuildElevenLabsGenerationMetadataInput): AudioGenerationMetadata {
  return parseAudioGenerationMetadata({
    provider,
    modelId,
    prompt: userPrompt.trim(),
    generatedAt,
    musicLengthMs,
    barRange,
    outputFormat,
    generationMode,
    clientRequestId,
    providerPrompt,
    providerRequestId,
    lyrics,
  });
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
}): AudioGenerationMetadata {
  const { provider } = input.success;
  if (provider === "acemusic" || provider === "mureka" || provider === "codex") {
    return buildSongGenerationMetadata(input);
  }

  if (input.success.provider === "lyria") {
    const metadata = buildLyriaGenerationMetadata({
      userPrompt: input.userPrompt,
      barRange: input.barRange,
      musicLengthMs: input.musicLengthMs,
      generatedAt: input.generatedAt,
      success: mergeGenerationSuccessMetadata(input.success, {
        providerPrompt: input.providerPrompt,
      }),
    });
    if (!input.sourceClipId) {
      return metadata;
    }
    return parseAudioGenerationMetadata({
      ...metadata,
      sourceClipId: input.sourceClipId,
    });
  }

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
