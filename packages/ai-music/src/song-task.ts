import { setTimeout as sleep } from "node:timers/promises";

import { z } from "zod";

import { MAX_PROVIDER_ERROR_MESSAGE_LENGTH, redactApiKey } from "./elevenlabs-diagnostics";
import { MusicCancelledError, MusicGenerationError } from "./errors";
import type { MusicGenerationResult } from "./result";

/** How often to ask whether a song is done. */
export const POLL_MS = 5_000;
/** One song at a time is the limit of most accounts, so a second one waits this long for its turn. */
const TIMEOUT_MS = 15 * 60_000;
/** Polls or downloads in a row that may fail before the song is given up. */
const MAX_FAILURES = 5;
const MAX_REDIRECTS = 5;
/** Room for 5 minutes of 48 kHz stereo WAV. A service is not trusted to stop by itself. */
const MAX_AUDIO_BYTES = 64 * 1024 * 1024;

export interface SongTaskDeps {
  apiKey: string;
  signal?: AbortSignal;
  fetch?: typeof fetch;
  /** Called once for a song that the service charges for, also when nobody waits for it any more. */
  onCharge?: () => void;
  /** Waits between requests. Tests replace it. */
  wait?: (ms: number, signal: AbortSignal) => Promise<unknown>;
}

interface Refusal {
  /** What went wrong, in plain words. */
  message: string;
  retryAfterMs?: number;
  /** Waiting won't help, such as when the credit has run out. */
  isFinal?: boolean;
}

/** A service that takes a song as a task, and is asked again and again until the song is done. */
export interface SongService {
  name: string;
  explain(response: Response): Promise<Refusal>;
}

interface SongRequestOptions extends Pick<RequestInit, "method" | "body" | "headers"> {
  /** For a download link, which needs no key and leads to another host. */
  isPublic?: boolean;
  /**
   * For a request that may be charged twice when it is sent twice. It is only repeated after a
   * 429, and this is what to say when it got no answer.
   */
  onlyOnce?: string;
}

/** Fetches and reads, and asks again while the service is busy or the connection drops, also halfway. */
type SongRequest = <T>(
  url: string,
  read: (response: Response) => Promise<T>,
  options?: SongRequestOptions,
) => Promise<T>;

export const readJson = (response: Response): Promise<unknown> => response.json();

/** Stops reading as soon as the audio is too large, so that it can't fill the memory. */
async function readAudio(response: Response, name: string): Promise<Uint8Array> {
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let size = 0;
  for await (const chunk of response.body ?? []) {
    size += chunk.byteLength;
    if (size > MAX_AUDIO_BYTES) {
      throw new MusicGenerationError(
        `${name} returned more than ${MAX_AUDIO_BYTES / (1024 * 1024)} MB of audio.`,
      );
    }
    chunks.push(chunk);
  }
  return new Uint8Array(await new Blob(chunks).arrayBuffer());
}

/**
 * Follows a download link, which the service chose, over https alone. Devices on the person's own
 * network, such as a router, answer plain http, and a redirect must not lead there.
 */
async function fetchDownload(fetchImpl: typeof fetch, url: string, init: RequestInit, name: string): Promise<Response> {
  let address = url;
  for (let redirects = 0; redirects <= MAX_REDIRECTS; redirects += 1) {
    const response = await fetchImpl(address, { ...init, redirect: "manual" });
    const location = response.status >= 300 && response.status < 400 && response.headers.get("location");
    if (!location) return response;
    await response.body?.cancel();
    const next = URL.parse(location, address);
    if (next?.protocol !== "https:") {
      throw new MusicGenerationError(`${name} sent the download to an address that is not secure, so Composer did not follow it.`);
    }
    address = next.href;
  }
  throw new MusicGenerationError(`${name} redirected the download too often.`);
}

/** Keeps the service's own words short and without the key, because the chat model reads them. */
function cleanError(error: unknown, apiKey: string): unknown {
  if (!(error instanceof MusicGenerationError)) return error;
  const message = redactApiKey(error.message, apiKey).slice(0, MAX_PROVIDER_ERROR_MESSAGE_LENGTH);
  return message === error.message ? error : new MusicGenerationError(message, error);
}

/** Statuses after which the same request can be sent again. */
const canRetry = (status: number) => status === 409 || status === 429 || status >= 500;

export interface SongTask {
  request: SongRequest;
  /** Reads an answer, and says so in plain words when it isn't the one the service documents. */
  readAnswer<T>(schema: z.ZodType<T>, body: unknown): T;
  /** Asks for the task until `isDone`. */
  poll<T>(url: string, schema: z.ZodType<T>, isDone: (task: T) => boolean): Promise<T>;
  download(url: string): Promise<Uint8Array>;
}

/** Runs the steps of one song, within the time it may take and until the user stops it. */
export async function runSongTask(
  service: SongService,
  deps: SongTaskDeps,
  steps: (task: SongTask) => Promise<MusicGenerationResult>,
): Promise<MusicGenerationResult> {
  const deadline = AbortSignal.timeout(TIMEOUT_MS);
  const signal = deps.signal ? AbortSignal.any([deps.signal, deadline]) : deadline;
  try {
    return await steps(createTask(service, deps, signal));
  } catch (error) {
    if (deps.signal?.aborted) throw new MusicCancelledError();
    if (deadline.aborted) {
      throw new MusicGenerationError(
        `${service.name} took longer than 15 minutes. If the song still finishes, ${service.name} charges for it.`,
        { mayBeCharged: true },
      );
    }
    throw cleanError(error, deps.apiKey);
  }
}

function createTask(
  service: SongService,
  { apiKey, fetch: fetchImpl = fetch, wait = defaultWait }: SongTaskDeps,
  signal: AbortSignal,
): SongTask {
  const request: SongRequest = async (url, read, options = {}) => {
    const { isPublic, onlyOnce, headers, ...init } = options;
    let failures = 0;
    for (;;) {
      let response: Response | undefined;
      try {
        response = isPublic
          ? await fetchDownload(fetchImpl, url, { ...init, headers: { ...headers }, signal }, service.name)
          : await fetchImpl(url, { ...init, headers: { ...headers, Authorization: `Bearer ${apiKey}` }, signal });
        if (response.ok) return await read(response);
      } catch (error) {
        signal.throwIfAborted();
        if (error instanceof MusicGenerationError) throw error;
        response = undefined;
      }

      if (!response && onlyOnce) throw new MusicGenerationError(onlyOnce, { mayBeCharged: true });
      const refusal: Refusal = response
        ? await service.explain(response)
        : { message: `Could not reach ${service.name}. Check your connection.` };
      // A full queue isn't a failure: the song waits until the one before it is done.
      const isBusy = response?.status === 429;
      if (!isBusy) failures += 1;
      if (
        refusal.isFinal ||
        failures >= MAX_FAILURES ||
        (response && !canRetry(response.status)) ||
        (onlyOnce && !isBusy)
      ) {
        // A server that fails may still have taken the song.
        const mayBeCharged = onlyOnce !== undefined && (response?.status ?? 0) >= 500;
        throw new MusicGenerationError(refusal.message, { mayBeCharged });
      }
      await wait(Math.max(POLL_MS, refusal.retryAfterMs ?? 0), signal);
    }
  };

  const readAnswer: SongTask["readAnswer"] = (schema, body) => {
    const parsed = schema.safeParse(body);
    if (parsed.success) return parsed.data;
    throw new MusicGenerationError(
      `Composer could not read ${service.name}'s answer. The song may still have been made and charged.`,
    );
  };

  return {
    request,
    readAnswer,
    poll: async (url, schema, isDone) => {
      for (;;) {
        await wait(POLL_MS, signal);
        const task = readAnswer(schema, await request(url, readJson));
        if (isDone(task)) return task;
      }
    },
    download: (url) =>
      request(url, (response) => readAudio(response, service.name), { isPublic: true }),
  };
}

export const defaultWait = (ms: number, signal: AbortSignal) => sleep(ms, undefined, { signal });
