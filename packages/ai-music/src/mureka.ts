import { z } from "zod";

import { MusicGenerationError } from "./errors";
import {
  MUREKA_MAX_MS,
  MUREKA_MAX_PROMPT_LENGTH,
  MUREKA_MIN_MS,
  MUREKA_MODEL_ID,
} from "./mureka-limits";
import { parseTimedSections, type MusicGenerationResult } from "./result";
import { readJson, runSongTask, type SongService, type SongTask, type SongTaskDeps } from "./song-task";

const API_URL = "https://api.mureka.ai/v1";
/** Costs nothing, so it also shows whether a key works. */
export const MUREKA_BILLING_URL = `${API_URL}/account/billing`;

export interface MurekaGenerateInput {
  requestId: string;
  /** The style: genre, voice, instruments and mood. */
  prompt: string;
  musicLengthMs: number;
  /** False when there should be singing, which takes lyrics. */
  forceInstrumental?: boolean;
  /** Words to sing. */
  lyrics?: string;
}

const errorSchema = z.object({ error: z.object({ message: z.string() }) });

const submittedSchema = z.object({ id: z.string().min(1) });

/** A link that can't be used counts as none, so that the song can still come from another one. */
const linkSchema = z.url({ protocol: /^https$/ }).optional().catch(undefined);

const lyricsSectionSchema = z.object({
  section_type: z.string().min(1),
  start: z.number(),
  end: z.number(),
});

const taskSchema = z.object({
  status: z.string(),
  failed_reason: z.string().nullish(),
  choices: z
    .array(
      z.object({
        url: linkSchema,
        flac_url: linkSchema,
        /** Only for songs with words. Without them the song is still good. */
        lyrics_sections: z.array(lyricsSectionSchema).optional().catch(undefined),
      }),
    )
    .nullish(),
});

const FINISHED = ["succeeded", "failed", "timeouted", "cancelled"];

type LyricsSection = z.infer<typeof lyricsSectionSchema>;

const OUT_OF_CREDIT =
  "The Mureka account has run out of API credit. Top it up at platform.mureka.ai. A membership on Mureka's website does not pay for the API.";

/**
 * Mureka says 429 both while another song is being made and for an empty account.
 * @see https://platform.mureka.ai/docs/en/error-codes.html
 */
const isOutOfCredit = (message: string) => /quota|billing/i.test(message);

const MUREKA: SongService = {
  name: "Mureka",
  async explain(response) {
    const { status } = response;
    if (status === 401) {
      return { message: "Mureka did not accept the API key. Check it under Settings → API keys." };
    }
    if (status === 403) return { message: "Mureka's API does not work in your region." };
    const body = errorSchema.safeParse(await response.json().catch(() => null));
    const message = body.data?.error.message || `Mureka returned error ${status}.`;
    if (status === 429 && isOutOfCredit(message)) return { message: OUT_OF_CREDIT, isFinal: true };
    return { message };
  },
};

/** Writes a song, or an instrumental when there are no lyrics. */
export async function generateMurekaMusic(
  input: MurekaGenerateInput,
  deps: SongTaskDeps,
): Promise<MusicGenerationResult> {
  // Mureka does write lyrics itself, but then a song costs $0.50 and not $0.15.
  if (input.forceInstrumental === false && !input.lyrics) {
    throw new MusicGenerationError(
      "Composer gives Mureka the words to sing. Nothing was generated or charged. Write lyrics, and send them with the request.",
    );
  }
  const excess = input.prompt.length - MUREKA_MAX_PROMPT_LENGTH;
  if (excess > 0) {
    throw new MusicGenerationError(
      `Mureka takes a shorter description than this one. Nothing was generated or charged. Shorten the prompt by at least ${excess} characters.`,
    );
  }
  return runSongTask(MUREKA, deps, (task) => makeSong(input, task, deps.onCharge));
}

async function makeSong(
  input: MurekaGenerateInput,
  { request, readAnswer, poll, download }: SongTask,
  onCharge: SongTaskDeps["onCharge"],
): Promise<MusicGenerationResult> {
  const { requestId, prompt } = input;
  const lyrics = input.forceInstrumental ? undefined : input.lyrics;
  const tasksUrl = `${API_URL}/${lyrics ? "song" : "instrumental"}`;
  const durationMs = Math.min(MUREKA_MAX_MS, Math.max(MUREKA_MIN_MS, input.musicLengthMs));

  // Mureka can't cancel a song, so once it takes one, only its own failure can make it free.
  let isCharged = false;
  let taskId: string;
  let song;
  try {
    const submitted = await request(
      `${tasksUrl}/generate`,
      (response) => {
        isCharged = true;
        return readJson(response);
      },
      {
        headers: { "Content-Type": "application/json" },
        method: "POST",
        body: JSON.stringify({
          model: MUREKA_MODEL_ID,
          ...(lyrics && { lyrics }),
          prompt,
          duration: Math.ceil(durationMs / 1000),
          // Mureka makes two when it isn't told, and charges for both.
          n: 1,
        }),
        onlyOnce:
          "The connection to Mureka failed before it answered. It may still make this song and charge for it, so check the billing page at platform.mureka.ai before you try again.",
      },
    );
    taskId = readAnswer(submittedSchema, submitted).id;
    const task = await poll(
      `${tasksUrl}/query/${encodeURIComponent(taskId)}`,
      taskSchema,
      ({ status }) => FINISHED.includes(status),
    );
    if (task.status !== "succeeded") {
      isCharged = false;
      throw new MusicGenerationError(
        `Mureka could not make this song (${task.failed_reason || task.status}). Its billing page at platform.mureka.ai shows whether it was charged.`,
      );
    }
    song = task.choices?.[0];
  } finally {
    if (isCharged) onCharge?.();
  }
  const link = song?.flac_url ?? song?.url;
  if (!song || !link) throw new MusicGenerationError("Mureka returned no audio.");
  const sections = parseTimedSections(song.lyrics_sections?.map(toTimedSection));
  return {
    audio: await download(link),
    metadata: {
      clientRequestId: requestId,
      generationMode: "prompt",
      provider: "mureka",
      modelId: MUREKA_MODEL_ID,
      providerPrompt: prompt,
      providerRequestId: taskId,
      outputFormat: song.flac_url ? "audio/flac" : "audio/mpeg",
      ...(lyrics && { lyrics }),
    },
    ...(sections && { sections }),
  };
}

/** Mureka names sections in lower case, such as "pre-chorus". */
const toTimedSection = ({ section_type: type, start, end }: LyricsSection) => ({
  name: type.charAt(0).toUpperCase() + type.slice(1),
  startMs: start,
  endMs: end,
});
