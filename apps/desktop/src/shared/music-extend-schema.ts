import { z } from "zod";
import { lyricsSchema, MAX_PROVIDER_ID_LENGTH } from "@composer/song/music-generation-provenance";
import { audioAssetPathSchema } from "@composer/song/project-file";
import { musicLyricsSchema, musicRequestIdSchema } from "./music-generation-schema";
import {
  MAX_GENERATION_CHUNK_MS,
  MIN_INPAINT_REPLACEMENT_MS,
} from "./music-inpaint-constants";
import { MUSIC_PROVIDER_IDS } from "./music-provider";

const fileMsSchema = z.number().int().min(0).max(600_000);

/** Shortest and longest new part, which both services accept. */
export const MIN_EXTENSION_MS = MIN_INPAINT_REPLACEMENT_MS;
export const MAX_EXTENSION_MS = MAX_GENERATION_CHUNK_MS;

export const musicExtendRequestSchema = z
  .object({
    requestId: musicRequestIdSchema,
    projectGeneration: z.number().int().min(0),
    assetPath: audioAssetPathSchema,
    providerSongId: z.string().trim().min(1).max(MAX_PROVIDER_ID_LENGTH).optional(),
    sourceModelId: z.string().trim().min(1).max(64).optional(),
    /** The words of a clip from Lyria, which does not repeat those it keeps. */
    sourceLyrics: lyricsSchema.optional(),
    /** The service that made the clip. It can continue without an upload. */
    sourceProviderId: z.enum(MUSIC_PROVIDER_IDS).optional(),
    /** Whether the new part goes before, inside or after the part of the file that plays. */
    place: z.enum(["start", "middle", "end"]),
    /** Where in the file the new part goes. */
    atMs: fileMsSchema,
    /** The part of the file that the clip plays. */
    sourceWindowMs: z
      .object({ startMs: fileMsSchema, endMs: fileMsSchema })
      .strict(),
    /** Length of the whole file. */
    fileMs: z.number().int().positive(),
    addedMs: z.number().int().min(MIN_EXTENSION_MS).max(MAX_EXTENSION_MS),
    prompt: z.string().trim().min(1).max(2000),
    lyrics: musicLyricsSchema.optional(),
    confirmUploadCost: z.boolean(),
  })
  .strict()
  .refine(
    ({ atMs, sourceWindowMs: { startMs, endMs } }) => atMs >= startMs && atMs <= endMs,
    { path: ["atMs"], message: "The new part must touch the part of the file that plays." },
  );

export type MusicExtendRequest = z.infer<typeof musicExtendRequestSchema>;
