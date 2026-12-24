import { z } from "zod";

import { musicRequestIdSchema } from "./music-generation-schema";
import {
  ELEVENLABS_MUSIC_MODEL_ID,
  MAX_FINETUNE_ID_LENGTH,
} from "@composer/song/music-generation-provenance";
import {
  DEFAULT_FINETUNE_PAGE_SIZE,
  DEFAULT_FINETUNE_STRENGTH,
  MAX_FINETUNE_GENRE_LENGTH,
  MAX_FINETUNE_NAME_LENGTH,
  MAX_FINETUNE_PAGE_SIZE,
  MAX_FINETUNE_STRENGTH,
  MAX_FINETUNE_TAG_COUNT,
  MAX_FINETUNE_TAG_LENGTH,
  MIN_FINETUNE_NAME_LENGTH,
  MIN_FINETUNE_PAGE_SIZE,
  MIN_FINETUNE_STRENGTH,
  MUSIC_FINETUNE_CREATE_CONFIRMATION_MESSAGE,
} from "./music-finetune-constants";

export const musicFinetuneStatusSchema = z.enum([
  "pending",
  "in_progress",
  "completed",
  "failed",
  "blocked",
]);

export type MusicFinetuneStatus = z.infer<typeof musicFinetuneStatusSchema>;

export const musicFinetuneFailureReasonSchema = z.enum([
  "audio_processing_failed",
  "copyright_violation",
  "training_failed",
]);

export type MusicFinetuneFailureReason = z.infer<
  typeof musicFinetuneFailureReasonSchema
>;

export const musicFinetuneVisibilitySchema = z.enum([
  "private",
  "workspace",
  "public",
]);

export type MusicFinetuneVisibility = z.infer<
  typeof musicFinetuneVisibilitySchema
>;

export const musicFinetuneCreateVisibilitySchema = z.enum([
  "private",
  "workspace",
]);

export type MusicFinetuneCreateVisibility = z.infer<
  typeof musicFinetuneCreateVisibilitySchema
>;

export const musicFinetuneCreatedBySchema = z.enum([
  "self",
  "workspace",
  "elevenlabs",
]);

export type MusicFinetuneCreatedBy = z.infer<typeof musicFinetuneCreatedBySchema>;

export const musicFinetuneListCreatedByFilterSchema = z.enum([
  "self",
  "workspace",
  "elevenlabs",
]);

export const musicFinetuneListVisibilityFilterSchema = z.enum([
  "private",
  "workspace",
  "public",
]);

export const musicFinetuneListSortSchema = z.enum(["created_at", "name"]);

export const musicFinetuneListSortDirectionSchema = z.enum(["asc", "desc"]);

const finetuneIdSchema = z.string().trim().min(1).max(MAX_FINETUNE_ID_LENGTH);

const finetuneNameSchema = z
  .string()
  .trim()
  .min(MIN_FINETUNE_NAME_LENGTH)
  .max(MAX_FINETUNE_NAME_LENGTH);

const finetuneGenreSchema = z
  .string()
  .trim()
  .min(1)
  .max(MAX_FINETUNE_GENRE_LENGTH);

const finetuneTagsSchema = z
  .array(z.string().trim().min(1).max(MAX_FINETUNE_TAG_LENGTH))
  .max(MAX_FINETUNE_TAG_COUNT);

export const finetuneStrengthSchema = z
  .number()
  .finite()
  .min(MIN_FINETUNE_STRENGTH)
  .max(MAX_FINETUNE_STRENGTH);

/** Clamps strength into the provider-allowed range (used when reading legacy persisted values). */
export function normalizeFinetuneStrength(strength: number): number {
  if (!Number.isFinite(strength)) {
    return DEFAULT_FINETUNE_STRENGTH;
  }
  return Math.min(
    MAX_FINETUNE_STRENGTH,
    Math.max(MIN_FINETUNE_STRENGTH, strength),
  );
}

/** Accepts legacy strengths below {@link MIN_FINETUNE_STRENGTH} on disk read and normalizes them. */
export const storedMusicFinetuneSelectionSchema = z
  .object({
    finetuneId: finetuneIdSchema,
    strength: z.number().finite().min(0).max(MAX_FINETUNE_STRENGTH),
  })
  .strict()
  .transform(({ finetuneId, strength }) => ({
    finetuneId,
    strength: normalizeFinetuneStrength(strength),
  }));

export const musicFinetuneSchema = z
  .object({
    id: finetuneIdSchema,
    name: finetuneNameSchema,
    primaryGenre: finetuneGenreSchema.optional(),
    tags: finetuneTagsSchema,
    status: musicFinetuneStatusSchema,
    trainingProgress: z.number().finite().min(0).max(1).optional(),
    visibility: musicFinetuneVisibilitySchema,
    createdBy: musicFinetuneCreatedBySchema,
    failureReason: musicFinetuneFailureReasonSchema.optional(),
    createdAt: z.string().datetime().optional(),
    updatedAt: z.string().datetime().optional(),
  })
  .strict();

export type MusicFinetune = z.infer<typeof musicFinetuneSchema>;

export const musicFinetuneListFilterSchema = z
  .object({
    cursor: z.string().trim().min(1).max(512).optional(),
    pageSize: z
      .number()
      .int()
      .min(MIN_FINETUNE_PAGE_SIZE)
      .max(MAX_FINETUNE_PAGE_SIZE)
      .default(DEFAULT_FINETUNE_PAGE_SIZE),
    createdBy: musicFinetuneListCreatedByFilterSchema.optional(),
    visibility: musicFinetuneListVisibilityFilterSchema.optional(),
    sort: musicFinetuneListSortSchema.default("created_at"),
    sortDirection: musicFinetuneListSortDirectionSchema.default("desc"),
  })
  .strict();

export type MusicFinetuneListFilter = z.infer<
  typeof musicFinetuneListFilterSchema
>;

export const musicFinetuneListPageSchema = z
  .object({
    finetunes: z.array(musicFinetuneSchema),
    hasMore: z.boolean(),
    nextCursor: z.string().trim().min(1).max(512).optional(),
  })
  .strict();

export type MusicFinetuneListPage = z.infer<typeof musicFinetuneListPageSchema>;

export const musicFinetuneCreateRequestSchema = z
  .object({
    requestId: musicRequestIdSchema,
    name: finetuneNameSchema,
    primaryGenre: finetuneGenreSchema,
    tags: finetuneTagsSchema.optional(),
    visibility: musicFinetuneCreateVisibilitySchema.default("private"),
    modelId: z.literal(ELEVENLABS_MUSIC_MODEL_ID).optional(),
    confirmOwnership: z.boolean(),
    confirmTrainingCost: z.boolean(),
  })
  .strict();

export type MusicFinetuneCreateRequest = z.infer<
  typeof musicFinetuneCreateRequestSchema
>;

export const musicFinetuneUpdateRequestSchema = z
  .object({
    id: finetuneIdSchema,
    name: finetuneNameSchema.optional(),
    primaryGenre: finetuneGenreSchema.optional(),
    tags: finetuneTagsSchema.optional(),
    visibility: musicFinetuneCreateVisibilitySchema.optional(),
  })
  .strict()
  .refine(
    (value) =>
      value.name !== undefined ||
      value.primaryGenre !== undefined ||
      value.tags !== undefined ||
      value.visibility !== undefined,
    {
      message: "At least one field must be provided to update a sound profile.",
    },
  );

export type MusicFinetuneUpdateRequest = z.infer<
  typeof musicFinetuneUpdateRequestSchema
>;

export const musicFinetuneSelectionSchema = z
  .object({
    finetuneId: finetuneIdSchema,
    strength: finetuneStrengthSchema.default(DEFAULT_FINETUNE_STRENGTH),
  })
  .strict();

export type MusicFinetuneSelection = z.infer<
  typeof musicFinetuneSelectionSchema
>;

export const musicFinetuneSetSelectionRequestSchema = z
  .object({
    finetuneId: finetuneIdSchema,
    strength: finetuneStrengthSchema.default(DEFAULT_FINETUNE_STRENGTH),
  })
  .strict();

export type MusicFinetuneSetSelectionRequest = z.infer<
  typeof musicFinetuneSetSelectionRequestSchema
>;

export const musicFinetuneClearSelectionRequestSchema = z
  .object({
    expectedFinetuneId: finetuneIdSchema,
  })
  .strict();

export type MusicFinetuneClearSelectionRequest = z.infer<
  typeof musicFinetuneClearSelectionRequestSchema
>;

export const MUSIC_FINETUNE_CREATE_CONFIRMATION_REQUIRED_KIND =
  "music-finetune-create-confirmation-required" as const;

export type MusicFinetuneCreateConfirmationRequiredEnvelope = {
  kind: typeof MUSIC_FINETUNE_CREATE_CONFIRMATION_REQUIRED_KIND;
  message: string;
  requiresOwnershipConfirmation: true;
  requiresTrainingCostConfirmation: true;
};

export function isMusicFinetuneCreateConfirmationRequiredEnvelope(
  value: unknown,
): value is MusicFinetuneCreateConfirmationRequiredEnvelope {
  return (
    typeof value === "object" &&
    value !== null &&
    (value as MusicFinetuneCreateConfirmationRequiredEnvelope).kind ===
      MUSIC_FINETUNE_CREATE_CONFIRMATION_REQUIRED_KIND
  );
}

export function createMusicFinetuneCreateConfirmationRequiredEnvelope(
  message: string = MUSIC_FINETUNE_CREATE_CONFIRMATION_MESSAGE,
): MusicFinetuneCreateConfirmationRequiredEnvelope {
  return {
    kind: MUSIC_FINETUNE_CREATE_CONFIRMATION_REQUIRED_KIND,
    message,
    requiresOwnershipConfirmation: true,
    requiresTrainingCostConfirmation: true,
  };
}

export const MUSIC_FINETUNE_CREATE_CANCELLED_KIND =
  "music-finetune-create-cancelled" as const;

export type MusicFinetuneCreateCancelledEnvelope = {
  kind: typeof MUSIC_FINETUNE_CREATE_CANCELLED_KIND;
  message: string;
};

export function isMusicFinetuneCreateCancelledEnvelope(
  value: unknown,
): value is MusicFinetuneCreateCancelledEnvelope {
  return (
    typeof value === "object" &&
    value !== null &&
    (value as MusicFinetuneCreateCancelledEnvelope).kind ===
      MUSIC_FINETUNE_CREATE_CANCELLED_KIND
  );
}

export function createMusicFinetuneCreateCancelledEnvelope(
  message = "Sound profile creation was cancelled.",
): MusicFinetuneCreateCancelledEnvelope {
  return {
    kind: MUSIC_FINETUNE_CREATE_CANCELLED_KIND,
    message,
  };
}

export const MUSIC_FINETUNE_PROVIDER_FAILURE_KIND =
  "music-finetune-provider-failure" as const;

export type MusicFinetuneProviderFailureEnvelope = {
  kind: typeof MUSIC_FINETUNE_PROVIDER_FAILURE_KIND;
  message: string;
  requestId?: string;
  httpStatus?: number;
};

export function isMusicFinetuneProviderFailureEnvelope(
  value: unknown,
): value is MusicFinetuneProviderFailureEnvelope {
  return (
    typeof value === "object" &&
    value !== null &&
    (value as MusicFinetuneProviderFailureEnvelope).kind ===
      MUSIC_FINETUNE_PROVIDER_FAILURE_KIND
  );
}

export function createMusicFinetuneProviderFailureEnvelope(
  message: string,
  options?: {
    requestId?: string;
    httpStatus?: number;
  },
): MusicFinetuneProviderFailureEnvelope {
  return {
    kind: MUSIC_FINETUNE_PROVIDER_FAILURE_KIND,
    message,
    ...(options?.requestId ? { requestId: options.requestId } : {}),
    ...(options?.httpStatus !== undefined
      ? { httpStatus: options.httpStatus }
      : {}),
  };
}

export function isFinetuneProfileNotFoundFailure(
  failure: MusicFinetuneProviderFailureEnvelope,
): boolean {
  return failure.httpStatus === 404;
}

export function isFinetuneFeatureUnavailableFailure(
  failure: MusicFinetuneProviderFailureEnvelope,
): boolean {
  return failure.httpStatus === 403;
}

export function isFinetuneTransientProviderFailure(
  failure: MusicFinetuneProviderFailureEnvelope,
): boolean {
  if (failure.httpStatus === undefined) {
    return true;
  }
  if (failure.httpStatus === 404) {
    return false;
  }
  if (failure.httpStatus === 401 || failure.httpStatus === 403) {
    return true;
  }
  if (failure.httpStatus === 429) {
    return true;
  }
  return failure.httpStatus >= 500;
}

export function isMusicFinetuneTerminalStatus(
  status: MusicFinetuneStatus,
): boolean {
  return status === "completed" || status === "failed" || status === "blocked";
}

export function isMusicFinetuneSelectable(
  finetune: Pick<MusicFinetune, "status">,
): boolean {
  return finetune.status === "completed";
}

export function isMusicFinetuneOwnedByUser(
  finetune: Pick<MusicFinetune, "createdBy">,
): boolean {
  return finetune.createdBy === "self";
}

export function formatMusicFinetuneFailureReason(
  reason: MusicFinetuneFailureReason | undefined,
): string | undefined {
  if (!reason) return undefined;
  switch (reason) {
    case "audio_processing_failed":
      return "Training audio could not be processed.";
    case "copyright_violation":
      return "Training audio failed copyright screening.";
    case "training_failed":
      return "Model training failed.";
    default:
      return undefined;
  }
}

function mapNullableString(value: unknown): string | undefined {
  if (value === null || value === undefined) {
    return undefined;
  }
  return typeof value === "string" ? value : undefined;
}

function mapNullableFailureReason(
  value: unknown,
): MusicFinetuneFailureReason | undefined {
  if (value === null || value === undefined) {
    return undefined;
  }
  const parsed = musicFinetuneFailureReasonSchema.safeParse(value);
  return parsed.success ? parsed.data : undefined;
}

export function mapProviderFinetune(value: unknown): MusicFinetune | null {
  if (!value || typeof value !== "object") {
    return null;
  }
  const record = value as Record<string, unknown>;
  const mapped = {
    id: record.id,
    name: record.name,
    primaryGenre: mapNullableString(record.primary_genre ?? record.primaryGenre),
    tags: record.tags ?? [],
    status: record.status,
    trainingProgress: record.training_progress ?? record.trainingProgress,
    visibility: record.visibility,
    createdBy: record.created_by ?? record.createdBy,
    failureReason: mapNullableFailureReason(
      record.failure_reason ?? record.failureReason,
    ),
    createdAt: record.created_at ?? record.createdAt,
    updatedAt: record.updated_at ?? record.updatedAt,
  };
  const parsed = musicFinetuneSchema.safeParse(mapped);
  return parsed.success ? parsed.data : null;
}

export function mapProviderFinetuneListPage(value: unknown): MusicFinetuneListPage | null {
  if (!value || typeof value !== "object") {
    return null;
  }
  const record = value as Record<string, unknown>;
  const rawFinetunes = Array.isArray(record.finetunes) ? record.finetunes : [];
  const finetunes = rawFinetunes
    .map((entry) => mapProviderFinetune(entry))
    .filter((entry): entry is MusicFinetune => entry !== null);
  const mapped = {
    finetunes,
    hasMore: record.has_more ?? record.hasMore ?? false,
    nextCursor: record.next_cursor ?? record.nextCursor,
  };
  const parsed = musicFinetuneListPageSchema.safeParse(mapped);
  return parsed.success ? parsed.data : null;
}

export function buildFinetuneListQuery(
  filter: MusicFinetuneListFilter,
): URLSearchParams {
  const params = new URLSearchParams();
  params.set("page_size", String(filter.pageSize));
  params.set("sort", filter.sort);
  params.set("sort_direction", filter.sortDirection);
  if (filter.cursor) {
    params.set("cursor", filter.cursor);
  }
  if (filter.createdBy) {
    params.set("created_by", filter.createdBy);
  }
  if (filter.visibility) {
    params.set("visibility", filter.visibility);
  }
  return params;
}
