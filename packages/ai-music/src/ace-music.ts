import { setTimeout as sleep } from "node:timers/promises";

import { z } from "zod";

import { ACE_MUSIC_MAX_MS, ACE_MUSIC_MIN_MS, ACE_MUSIC_MODEL_ID } from "./ace-music-limits";
import { MusicCancelledError, MusicGenerationError } from "./errors";
import type { MusicGenerationResult } from "./result";

/** @see https://acemusic.ai/api-docs/ */
export const ACE_MUSIC_TASKS_URL = "https://api.acemusic.ai/v1/tasks";

/** How often ACE Music asks to be polled. */
const POLL_MS = 5_000;
/** One song at a time is the limit of most accounts, so a second one waits this long for its turn. */
const TIMEOUT_MS = 15 * 60_000;
/** Polls or downloads in a row that may fail before the song is given up. */
const MAX_FAILURES = 5;

export interface AceMusicDeps {
  apiKey: string;
  signal?: AbortSignal;
  fetch?: typeof fetch;
  /** Called once for a song that ACE Music charges for, also when nobody waits for it any more. */
  onCharge?: () => void;
  /** Waits between requests. Tests replace it. */
  wait?: (ms: number, signal: AbortSignal) => Promise<unknown>;
}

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

type AceMusicTask = z.infer<typeof taskSchema>;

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

/** Reads an answer, and says so in plain words when it isn't the one ACE Music documents. */
function readAnswer<T>(schema: z.ZodType<T>, body: unknown): T {
  const parsed = schema.safeParse(body);
  if (parsed.success) return parsed.data;
  throw new MusicGenerationError(
    "Composer could not read ACE Music's answer. The song may still be in the ACE Music developer console.",
  );
}

/** Statuses after which the same request can be sent again. */
const canRetry = (status: number) => status === 409 || status === 429 || status >= 500;

/** Writes a song, or an instrumental when there are no lyrics. */
export async function generateAceMusic(
  input: AceMusicGenerateInput,
  deps: AceMusicDeps,
): Promise<MusicGenerationResult> {
  if (input.forceInstrumental === false && !input.lyrics) {
    throw new MusicGenerationError(
      "ACE Music only sings words that it is given. Nothing was generated or charged. Write lyrics, and send them with the request.",
    );
  }
  const deadline = AbortSignal.timeout(TIMEOUT_MS);
  const signal = deps.signal ? AbortSignal.any([deps.signal, deadline]) : deadline;
  try {
    return await makeSong(input, deps, signal);
  } catch (error) {
    if (deps.signal?.aborted) throw new MusicCancelledError();
    if (deadline.aborted) {
      throw new MusicGenerationError(
        "ACE Music took longer than 15 minutes. If the song still finishes, ACE Music charges for it and lists it in its developer console.",
      );
    }
    throw error;
  }
}

async function makeSong(
  input: AceMusicGenerateInput,
  deps: AceMusicDeps,
  signal: AbortSignal,
): Promise<MusicGenerationResult> {
  const { requestId, prompt, score } = input;
  const lyrics = input.forceInstrumental ? undefined : input.lyrics;
  const request = createRequest(deps, signal);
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
    const task = await finishedTask(taskId, request, deps, signal);
    if (task.status === "failed") {
      isCharged = false;
      throw new MusicGenerationError(
        `ACE Music could not make this song, and did not charge for it. ${explain(task.error ?? {})}`,
      );
    }
    song = task.result?.songs?.[0];
  } finally {
    if (isCharged) deps.onCharge?.();
  }
  const link = song?.flac_url ?? song?.audio_url;
  if (!song || !link) throw new MusicGenerationError("ACE Music returned no audio.");
  const audio = await request(link, (response) => response.arrayBuffer(), { isPublic: true });
  return {
    audio: new Uint8Array(audio),
    metadata: {
      clientRequestId: requestId,
      generationMode: "prompt",
      provider: "acemusic",
      modelId: ACE_MUSIC_MODEL_ID,
      providerPrompt: prompt,
      providerRequestId: taskId,
      aceMusicOutputFormat: song.flac_url ? "audio/flac" : "audio/mpeg",
      ...(lyrics ? { lyrics } : {}),
    },
  };
}

type AceMusicRequest = <T>(
  url: string,
  read: (response: Response) => Promise<T>,
  init?: RequestInit & { isPublic?: boolean },
) => Promise<T>;

const readJson = (response: Response): Promise<unknown> => response.json();

/** Fetches and reads, and asks again while ACE Music is busy or the connection drops, also halfway. */
function createRequest(
  { apiKey, fetch: fetchImpl = fetch, wait = defaultWait }: AceMusicDeps,
  signal: AbortSignal,
): AceMusicRequest {
  return async (url, read, { isPublic, headers, ...init } = {}) => {
    let failures = 0;
    for (;;) {
      let response: Response | undefined;
      try {
        response = await fetchImpl(url, {
          ...init,
          // A download link needs no key, and leads to another host.
          headers: { ...headers, ...(isPublic ? {} : { Authorization: `Bearer ${apiKey}` }) },
          signal,
        });
        if (response.ok) return await read(response);
      } catch {
        signal.throwIfAborted();
        response = undefined;
      }

      const error = response ? await readError(response) : {};
      // A full queue isn't a failure: the song waits until the one before it is done.
      if (response?.status !== 429) failures += 1;
      if (failures >= MAX_FAILURES || (response && !canRetry(response.status))) {
        throw new MusicGenerationError(
          response
            ? explain(error, response.status)
            : "Could not reach ACE Music. Check your connection.",
        );
      }
      await wait(Math.max(POLL_MS, (error.retry_after_sec ?? 0) * 1000), signal);
    }
  };
}

const defaultWait = (ms: number, signal: AbortSignal) => sleep(ms, undefined, { signal });

/** Follows a task until it succeeds or fails. */
async function finishedTask(
  taskId: string,
  request: AceMusicRequest,
  { wait = defaultWait }: AceMusicDeps,
  signal: AbortSignal,
): Promise<AceMusicTask> {
  const url = `${ACE_MUSIC_TASKS_URL}/${encodeURIComponent(taskId)}`;
  for (;;) {
    await wait(POLL_MS, signal);
    const task = readAnswer(taskSchema, await request(url, readJson));
    if (task.status === "succeeded" || task.status === "failed") return task;
  }
}
