import { z } from "zod";

import { ACE_MUSIC_MAX_MS, ACE_MUSIC_MIN_MS, ACE_MUSIC_MODEL_ID } from "./ace-music-limits";
import { MusicGenerationError } from "./errors";
import type { MusicGenerationResult } from "./result";
import { readJson, runSongTask, type SongService, type SongTask, type SongTaskDeps } from "./song-task";

/** @see https://acemusic.ai/api-docs/ */
export const ACE_MUSIC_TASKS_URL = "https://api.acemusic.ai/v1/tasks";

export interface AceMusicGenerateInput {
  requestId: string;
  /** The style: genre, voice, instruments and mood. */
  prompt: string;
  musicLengthMs: number;
  /** False when there should be singing, which takes lyrics: ACE Music doesn't write any itself. */
  forceInstrumental?: boolean;
  /** Words to sing. */
  lyrics?: string;
  /** From `writeAceMusicScore`. ACE Music follows it loosely, not note for note. */
  score?: string;
}

const errorSchema = z.object({
  type: z.string().optional(),
  code: z.string().optional(),
  message: z.string().optional(),
  retry_after_sec: z.number().nonnegative().optional(),
});

type AceMusicError = z.infer<typeof errorSchema>;

const submittedSchema = z.object({ task_id: z.string().min(1) });

const linkSchema = z.url({ protocol: /^https$/ }).nullish();

const taskSchema = z.object({
  status: z.string(),
  error: errorSchema.nullish(),
  result: z
    .object({
      songs: z.array(z.object({ audio_url: linkSchema, flac_url: linkSchema })).optional(),
    })
    .nullish(),
});

function explain({ type, code, message }: AceMusicError, status?: number): string {
  if (code === "model_not_enabled") {
    return "This ACE Music account can't use ACE Music v1.1 yet. Turn the model on in the ACE Music developer console.";
  }
  if (code === "key_disabled" || code === "key_revoked") {
    return "This ACE Music key was turned off. Use another one under Settings → API keys.";
  }
  if (type === "unauthorized" || status === 401) {
    return "ACE Music did not accept the API key. Check it under Settings → API keys.";
  }
  if (type === "insufficient_credit" || status === 402) {
    return "The ACE Music account has run out of API credit. Top it up in the ACE Music developer console. A website subscription does not pay for the API.";
  }
  return message ?? `ACE Music returned error ${type ?? status ?? "without details"}.`;
}

async function readError(response: Response): Promise<AceMusicError> {
  const body = z
    .object({ error: errorSchema })
    .safeParse(await response.json().catch(() => null));
  return body.success ? body.data.error : {};
}

const ACE_MUSIC: SongService = {
  name: "ACE Music",
  async explain(response) {
    const error = await readError(response);
    return {
      message: explain(error, response.status),
      retryAfterMs: (error.retry_after_sec ?? 0) * 1000,
    };
  },
};

/** Writes a song, or an instrumental when there are no lyrics. */
export async function generateAceMusic(
  input: AceMusicGenerateInput,
  deps: SongTaskDeps,
): Promise<MusicGenerationResult> {
  if (input.forceInstrumental === false && !input.lyrics) {
    throw new MusicGenerationError(
      "ACE Music only sings words that it is given. Nothing was generated or charged. Write lyrics, and send them with the request.",
    );
  }
  return runSongTask(ACE_MUSIC, deps, (task) => makeSong(input, task, deps.onCharge));
}

async function makeSong(
  input: AceMusicGenerateInput,
  { request, readAnswer, poll, download }: SongTask,
  onCharge: SongTaskDeps["onCharge"],
): Promise<MusicGenerationResult> {
  const { requestId, prompt, score } = input;
  const lyrics = input.forceInstrumental ? undefined : input.lyrics;
  const durationMs = Math.min(ACE_MUSIC_MAX_MS, Math.max(ACE_MUSIC_MIN_MS, input.musicLengthMs));

  // ACE Music can't cancel a song, so once it takes one, only its own failure makes it free.
  let isCharged = false;
  const readAccepted = (response: Response) => {
    isCharged = true;
    return readJson(response);
  };
  let taskId: string;
  let song;
  try {
    const submitted = await request(ACE_MUSIC_TASKS_URL, readAccepted, {
      // Sending it again after a lost connection can't start, or charge for, a second song.
      headers: { "Content-Type": "application/json", "Idempotency-Key": requestId },
      method: "POST",
      body: JSON.stringify({
        capability: "song_generate",
        params: {
          model: ACE_MUSIC_MODEL_ID,
          caption: prompt,
          ...(lyrics ? { lyrics } : { instrumental: true }),
          ...(score ? { abc: score } : {}),
          duration_sec: Math.ceil(durationMs / 1000),
          // Lossless, and half the size of a WAV. An MP3 always comes with it.
          formats: ["flac"],
        },
      }),
    });
    taskId = readAnswer(submittedSchema, submitted).task_id;
    const task = await poll(
      `${ACE_MUSIC_TASKS_URL}/${encodeURIComponent(taskId)}`,
      taskSchema,
      ({ status }) => status === "succeeded" || status === "failed",
    );
    if (task.status === "failed") {
      isCharged = false;
      throw new MusicGenerationError(
        `ACE Music could not make this song, and did not charge for it. ${explain(task.error ?? {})}`,
      );
    }
    song = task.result?.songs?.[0];
  } finally {
    if (isCharged) onCharge?.();
  }
  const link = song?.flac_url ?? song?.audio_url;
  if (!song || !link) throw new MusicGenerationError("ACE Music returned no audio.");
  return {
    audio: await download(link),
    metadata: {
      clientRequestId: requestId,
      generationMode: "prompt",
      provider: "acemusic",
      modelId: ACE_MUSIC_MODEL_ID,
      providerPrompt: prompt,
      providerRequestId: taskId,
      outputFormat: song.flac_url ? "audio/flac" : "audio/mpeg",
      ...(lyrics ? { lyrics } : {}),
    },
  };
}
