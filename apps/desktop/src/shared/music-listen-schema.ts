import { z } from "zod";

import { musicRequestIdSchema } from "@composer/ai-music/music-generation-schema";
import { timeSignatureLabelSchema } from "@composer/song/time-signature";

/** Gemini mixes to mono and lowers the quality anyway, so send no more than it uses. */
export const LISTEN_SAMPLE_RATE = 24_000;
export const LISTEN_MAX_SECONDS = 120;
const MAX_LISTEN_UPLOAD_BYTES = LISTEN_MAX_SECONDS * LISTEN_SAMPLE_RATE * 2 + 1024;

export const musicListenRequestSchema = z
  .object({
    requestId: musicRequestIdSchema,
    /** Mono mix of whole bars, starting on beat 1. */
    wav: z
      .custom<Uint8Array>((value) => value instanceof Uint8Array)
      .refine((wav) => wav.byteLength <= MAX_LISTEN_UPLOAD_BYTES, {
        message: "The selected bars are too long.",
      }),
    /** Gemini names chords well when it knows the grid, and guesses tempo badly. */
    tempoBpm: z.number().positive().max(400),
    timeSignature: timeSignatureLabelSchema,
    bars: z.number().int().positive(),
    /** The user agreed to upload the audio and pay for the request. */
    confirmUpload: z.literal(true),
  })
  .strict();

export type MusicListenRequest = z.infer<typeof musicListenRequestSchema>;

export const musicListenResultSchema = z.object({
  summary: z.string().describe("What the clip sounds like, in one or two sentences"),
  instruments: z.array(z.string()),
  key: z.string(),
  drumPattern: z.string(),
  bars: z
    .array(
      z.object({
        bar: z.number().int().describe("Counted from 1"),
        chords: z.array(z.string()),
      }),
    )
    .describe("The chords in each bar, in order. Every bar is listed."),
  suggestion: z
    .string()
    .describe("The one part that would help this clip most, and why"),
});

export type MusicListenResult = z.infer<typeof musicListenResultSchema>;
