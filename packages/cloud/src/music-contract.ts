import { z } from "zod";

import { LYRIA_MAX_UPLOAD_MS, LYRIA_MIN_UPLOAD_MS } from "@composer/ai-music/lyria-limits";
import type { LyriaAudio } from "@composer/ai-music/lyria-song";
import { ELEVENLABS_CREDITS_MAX_MS, ELEVENLABS_MUSIC_PROVIDER_CAPABILITIES } from "@composer/ai-music/music-provider";
import { musicLyricsSchema, musicRequestIdSchema } from "@composer/ai-music/music-generation-schema";
import { musicLayerPromptSchema, musicLayerVoiceSchema } from "@composer/ai-music/music-layer-schema";
import { millisecondRangeSchema } from "@composer/song/composition-plan";
import { lyricsSchema, MUSIC_LENGTH_MS_MAX, providerIdSchema } from "@composer/song/music-generation-provenance";

/** Vercel accepts requests of up to 20 MiB. This leaves room for the rest of the request. */
export const MAX_MUSIC_UPLOAD_BYTES = 19 * 1024 * 1024;

export const LYRIA_AUDIO_TYPES = [
  "audio/mpeg",
  "audio/wav",
  "audio/aiff",
  "audio/flac",
  "audio/ogg",
  "audio/m4a",
] as const satisfies readonly LyriaAudio["mimeType"][];

const timeSchema = z.number().int().min(0).max(LYRIA_MAX_UPLOAD_MS);
const lengthSchema = z.number().int().min(1).max(LYRIA_MAX_UPLOAD_MS);
const promptSchema = z.string().max(2_000);
const rangeSchema = z
  .object({ startMs: timeSchema, endMs: timeSchema })
  .strict()
  .refine(({ startMs, endMs }) => endMs > startMs, { message: "The range is empty." });

const shared = { requestId: musicRequestIdSchema };

/** The song to change: Lyria's own version of it, or else the audio that comes with the job. */
const songSchema = z
  .object({ songId: providerIdSchema.optional(), lyrics: lyricsSchema.optional() })
  .strict();

/** The music that Composer can ask its server for. Lyria makes it, unless the job names ElevenLabs. The audio comes next to it. */
export const musicJobSchema = z.discriminatedUnion("job", [
  z
    .object({
      job: z.literal("generate"),
      ...shared,
      prompt: promptSchema.min(1),
      musicLengthMs: lengthSchema,
      forceInstrumental: z.boolean().optional(),
      lyrics: musicLyricsSchema.optional(),
    })
    .strict(),
  z
    .object({
      job: z.literal("elevenLabsSong"),
      ...shared,
      prompt: promptSchema.min(1),
      musicLengthMs: z
        .number()
        .int()
        .min(ELEVENLABS_MUSIC_PROVIDER_CAPABILITIES.duration.minMs)
        .max(ELEVENLABS_CREDITS_MAX_MS),
      forceInstrumental: z.boolean().optional(),
      lyrics: musicLyricsSchema.optional(),
    })
    .strict(),
  z
    .object({
      job: z.literal("replaceSection"),
      ...shared,
      song: songSchema,
      // Google decides what is too long. Its own 5-minute songs can come out slightly longer.
      musicLengthMs: z.number().int().min(1).max(MUSIC_LENGTH_MS_MAX),
      rangeMs: millisecondRangeSchema,
      prompt: promptSchema,
    })
    .strict(),
  z
    .object({
      job: z.literal("extend"),
      ...shared,
      song: songSchema,
      songMs: lengthSchema,
      addedMs: lengthSchema,
      place: z.enum(["start", "middle", "end"]),
      atMs: timeSchema,
      prompt: promptSchema.min(1),
      lyrics: musicLyricsSchema.optional(),
    })
    .strict()
    .refine(({ songMs, addedMs }) => songMs + addedMs <= LYRIA_MAX_UPLOAD_MS, {
      message: "The song would be too long.",
    }),
  z
    .object({
      job: z.literal("followReference"),
      ...shared,
      prompt: promptSchema,
      musicLengthMs: lengthSchema,
      forceInstrumental: z.boolean().optional(),
      rangeMs: rangeSchema,
    })
    .strict(),
  z
    .object({
      job: z.literal("addPart"),
      ...shared,
      ...musicLayerPromptSchema.shape,
      voice: musicLayerVoiceSchema.optional(),
      durationMs: z.number().int().min(LYRIA_MIN_UPLOAD_MS).max(LYRIA_MAX_UPLOAD_MS),
      tempoBpm: z.number().positive().max(400),
      /** The app can do with only the arrangement. Older apps can't. */
      canSplit: z.boolean().optional(),
    })
    .strict(),
]);

export type MusicJob = z.infer<typeof musicJobSchema>;
export type ElevenLabsSongJob = Extract<MusicJob, { job: "elevenLabsSong" }>;

/** The names of the two parts of a music request. */
export const MUSIC_JOB_FIELD = "job";
export const MUSIC_AUDIO_FIELD = "audio";
