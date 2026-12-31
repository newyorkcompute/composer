import "server-only";
import { createGateway, generateSpeech } from "ai";
import { z } from "zod";

import { elevenLabsPrompt } from "@composer/ai-music/elevenlabs";
import { isMusicCancelledError, MusicGenerationError } from "@composer/ai-music/errors";
import type { MusicGenerationResult } from "@composer/ai-music/result";
import type { ElevenLabsSongJob } from "@composer/cloud/music-contract";
import {
  ELEVENLABS_MUSIC_OUTPUT_FORMAT,
  MAX_WORD_TIMESTAMP_COUNT,
  wordTimestampSchema,
} from "@composer/song/music-generation-provenance";

const PROVIDER = "elevenlabs";
/** The Gateway's name for `music_v2_5`. */
const GATEWAY_MODEL_ID = `${PROVIDER}/music-v2.5`;

/** Our switch. Without it, credits pay only for Lyria, and the app stops offering ElevenLabs to people without a key. */
export const creditsPayElevenLabs = () => process.env.ELEVENLABS_ON_CREDITS === "on";

/** The song is paid for, so words whose times can't be read are left out. */
const wordsSchema = z.array(wordTimestampSchema).min(1).max(MAX_WORD_TIMESTAMP_COUNT).optional().catch(undefined);

/** What the Gateway's library throws. */
const failureSchema = z.object({ cause: z.unknown(), statusCode: z.number().optional().catch(undefined) }).catch({ cause: undefined });

function toMusicError(error: unknown): unknown {
  if (error instanceof MusicGenerationError) return error;
  const { cause, statusCode } = failureSchema.parse(error);
  // The Gateway's library wraps what our own `fetch` threw.
  if (isMusicCancelledError(cause)) return cause;
  // The rest of the error can quote the prompt.
  console.error(`The AI Gateway made no ElevenLabs song, with status ${statusCode ?? "unknown"}`);
  if (statusCode === 400 || statusCode === 422) {
    return new MusicGenerationError(
      "ElevenLabs turned this song down, and it used no credits. It rejects prompts that name an artist, a band or a song, and lyrics from existing songs. Describe the sound instead, and try again.",
    );
  }
  if (statusCode === 429) {
    return new MusicGenerationError("ElevenLabs is busy right now. This used no credits. Try again in a minute.");
  }
  return new MusicGenerationError(
    "ElevenLabs could not make this song, and it used no credits. Try again, or pick Google Lyria in the model menu.",
  );
}

/** Writes a new song with ElevenLabs, through Vercel's AI Gateway. */
export async function writeElevenLabsSong(
  { requestId, prompt, lyrics, musicLengthMs, forceInstrumental }: ElevenLabsSongJob,
  send: typeof fetch,
): Promise<MusicGenerationResult> {
  try {
    const { audio, providerMetadata } = await generateSpeech({
      model: createGateway({ fetch: send }).speechModel(GATEWAY_MODEL_ID),
      text: elevenLabsPrompt(prompt, lyrics, "Shorten the lyrics, or pick Google Lyria in the model menu."),
      outputFormat: ELEVENLABS_MUSIC_OUTPUT_FORMAT,
      providerOptions: {
        [PROVIDER]: {
          musicLengthMs,
          forceInstrumental: forceInstrumental ?? !lyrics,
          withTimestamps: true,
        },
        gateway: { only: [PROVIDER] },
      },
      // We pay for each try.
      maxRetries: 0,
    });
    const wordTimestamps = wordsSchema.parse(providerMetadata[PROVIDER]?.wordTimestamps);
    return {
      audio: audio.uint8Array,
      metadata: {
        clientRequestId: requestId,
        generationMode: "prompt",
        providerPrompt: prompt,
        ...(wordTimestamps && { wordTimestamps }),
      },
    };
  } catch (error) {
    throw toMusicError(error);
  }
}
