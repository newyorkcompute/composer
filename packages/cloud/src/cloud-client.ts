import { setTimeout as pauseFor } from "node:timers/promises";

import { parseJsonEventStream, uiMessageChunkSchema, type UIMessageChunk } from "ai";
import { z } from "zod";

import { connectionProblem, toMusicConnectionError } from "@composer/ai-music/connection-error";
import { MusicCancelledError, MusicGenerationError } from "@composer/ai-music/errors";
import type { LyriaService } from "@composer/ai-music/lyria-service";
import {
  LyriaUploadNeededError,
  type LyriaAudio,
  type LyriaSongSource,
} from "@composer/ai-music/lyria-song";
import type { MusicGenerationResult } from "@composer/ai-music/result";

import type { CloudChatRequest } from "./chat-contract";
import {
  DICTATION_AUDIO_FIELD,
  DICTATION_NAMES_FIELD,
  dictationReplySchema,
} from "./dictation-contract";
import { creditBalanceSchema, type CreditBalance } from "./credits";
import {
  MAX_MUSIC_UPLOAD_BYTES,
  MUSIC_AUDIO_FIELD,
  MUSIC_JOB_FIELD,
  type ElevenLabsSongJob,
  type MusicJob,
} from "./music-contract";
import {
  publishedSongSchema,
  songUploadSchema,
  type PublishedSong,
  type PublishSongRequest,
} from "./songs-contract";
import { decodeMusicReply, MusicReplyCutOffError, type MusicReply } from "./music-reply";

export interface CloudClientDeps {
  /** Such as `https://composer.example`. */
  baseUrl: string;
  /** Null when nobody is signed in. */
  getAccessToken(): Promise<string | null>;
  /** Called when a paid request has ended, because the balance may have changed. */
  onPaid?(): void;
  /** Called with the server's reason when it turns a request away. */
  onRefused?(reason: string): void;
  fetch?: typeof fetch;
}

/** What our server refuses for until someone pays, and says so. */
const PAYMENT_REASONS: ReadonlySet<string> = new Set(["no_credits", "payment_failed", "trial_cap"]);

/** Composer's server refused a request, or could not be reached. Its message is for the user. */
export class CloudError extends Error {
  /** `reason` is one of the server's reasons, `signed_out`, `server_error` or `unreachable`. */
  constructor(
    readonly reason: string,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = "CloudError";
  }

  /** Only the account page can help, such as when the credits are used up. */
  get needsAccountPage(): boolean {
    return PAYMENT_REASONS.has(this.reason);
  }
}

/** The pause before each try to get music whose connection was lost. Our server keeps it for 15 minutes. */
const FETCH_AGAIN_DELAYS_MS = [2_000, 5_000, 15_000, 30_000, 60_000, 60_000, 60_000, 60_000, 60_000];

/** The pause before each try to pass on Stop. */
const STOP_DELAYS_MS = [0, 2_000, 5_000];

const isCutOff = (error: unknown) =>
  error instanceof MusicReplyCutOffError || connectionProblem(error) === "cut-off";

const musicPath = (requestId: string) => `/api/ai/music?requestId=${encodeURIComponent(requestId)}`;
const pause = (ms: number, signal: AbortSignal | undefined) => pauseFor(ms, undefined, { signal });

const refusalSchema = z.object({ reason: z.string(), message: z.string() });

async function toCloudError(response: Response): Promise<CloudError> {
  const refusal = refusalSchema.safeParse(await response.json().catch(() => null));
  if (refusal.success) return new CloudError(refusal.data.reason, refusal.data.message);
  // Vercel turns away a large upload before our server sees it, in words of its own.
  if (response.status === 413) {
    return new CloudError("too_large", "This is too large to send to Composer's server. Use a shorter part.");
  }
  return new CloudError("server_error", "Composer's server has a problem. Try again in a minute.");
}

/** Composer's own server, for people who use AI through their Composer account. */
export class CloudClient {
  constructor(private readonly deps: CloudClientDeps) {}

  async getCredits(signal?: AbortSignal): Promise<CreditBalance> {
    const response = await this.send("/api/ai/credits", { signal });
    return creditBalanceSchema.parse(await response.json());
  }

  /** Sends one step of a chat, and returns the answer while it is being written. */
  async streamChat(
    request: CloudChatRequest,
    signal?: AbortSignal,
  ): Promise<ReadableStream<UIMessageChunk>> {
    const { body } = await this.send("/api/ai/chat", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(request),
      signal,
    });
    if (!body) throw new CloudError("server_error", "Composer's server sent no answer. Try again.");
    return parseJsonEventStream({ stream: body, schema: uiMessageChunkSchema }).pipeThrough(
      new TransformStream({
        transform(chunk, controller) {
          if (!chunk.success) throw chunk.error;
          controller.enqueue(chunk.value);
        },
        flush: () => this.deps.onPaid?.(),
      }),
    );
  }

  /** Puts a finished song on the website. The MP3 goes straight to where songs are kept, not through our server. */
  async publishSong(song: PublishSongRequest, mp3: Uint8Array, signal?: AbortSignal): Promise<PublishedSong> {
    const started = await this.send("/api/songs", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(song),
      signal,
    });
    const { id, uploadUrl } = songUploadSchema.parse(await started.json());
    const sendFile = this.deps.fetch ?? fetch;
    const uploaded = await sendFile(uploadUrl, {
      method: "PUT",
      headers: { "content-type": "audio/mpeg" },
      body: Buffer.from(mp3),
      signal,
    }).catch(() => null);
    if (!uploaded?.ok) {
      throw new CloudError("unreachable", "The upload didn't finish. Check your internet connection and try again.");
    }
    return this.finishSong(id, signal);
  }

  /** Asks again after a lost answer: the song may be up already, and starting over would publish it twice. */
  private async finishSong(id: string, signal: AbortSignal | undefined): Promise<PublishedSong> {
    for (const delay of FETCH_AGAIN_DELAYS_MS) {
      try {
        const finished = await this.send(`/api/songs/${id}`, { method: "POST", signal });
        return publishedSongSchema.parse(await finished.json());
      } catch (error) {
        const isLost = isCutOff(error) || (error instanceof CloudError && error.reason === "unreachable");
        if (!isLost || signal?.aborted) throw error;
        await pause(delay, signal);
      }
    }
    throw new CloudError("unreachable", "The connection was lost. Look at your page on the website before you try again.");
  }

  /** Turns speech into text. Empty if no words were heard. */
  async transcribe(
    { wav, names }: { wav: Uint8Array; names: readonly string[] },
    signal?: AbortSignal,
  ): Promise<string> {
    const body = new FormData();
    body.set(DICTATION_AUDIO_FIELD, new Blob([Buffer.from(wav)], { type: "audio/wav" }));
    body.set(DICTATION_NAMES_FIELD, JSON.stringify(names));
    try {
      const response = await this.send("/api/ai/dictation", { method: "POST", body, signal });
      return dictationReplySchema.parse(await response.json()).text;
    } catch (error) {
      if (!(error instanceof CloudError && error.reason === "too_large")) throw error;
      throw new CloudError(
        error.reason,
        "This is too long to dictate with Composer credits. Keep it under two minutes, or use your own OpenAI or Gemini key.",
        { cause: error },
      );
    } finally {
      this.deps.onPaid?.();
    }
  }

  /** A new song from ElevenLabs, paid for with credits. */
  elevenLabsSong(
    input: Omit<ElevenLabsSongJob, "job">,
    signal?: AbortSignal,
  ): Promise<MusicGenerationResult> {
    return this.makeOne({ job: "elevenLabsSong", ...input }, undefined, signal);
  }

  /** Lyria, paid for with credits. */
  lyria(signal?: AbortSignal): LyriaService {
    const make = (job: MusicJob, audio?: LyriaAudio) => this.makeOne(job, audio, signal);
    /** Uploads the song only if Lyria can't continue its own version of it. */
    const edit = async (
      { songId, lyrics, readAudio }: LyriaSongSource,
      jobFor: (song: { songId?: string; lyrics?: string }) => MusicJob,
    ) => {
      if (songId) {
        try {
          return await make(jobFor({ songId, lyrics }));
        } catch (error) {
          if (!(error instanceof LyriaUploadNeededError && readAudio)) throw error;
        }
      }
      if (!readAudio) throw new LyriaUploadNeededError(false);
      return make(jobFor({ lyrics }), await readAudio());
    };
    return {
      generate: (input) => make({ job: "generate", ...input }),
      replaceSection: ({ song, ...input }) =>
        edit(song, (source) => ({ job: "replaceSection", ...input, song: source })),
      extend: ({ song, ...input }) =>
        edit(song, (source) => ({ job: "extend", ...input, song: source })),
      followReference: ({ reference, ...input }) =>
        make({ job: "followReference", ...input }, reference),
      addPart: async ({ mix, ...input }) => {
        const { audio, metadata } = await this.runMusicJob(
          { job: "addPart", ...input },
          { bytes: mix, mimeType: "audio/wav" },
          signal,
        );
        const [arrangement, part] = audio;
        if (!arrangement || (!part && !input.canSplit)) {
          throw new MusicGenerationError("Composer's server left out the new part. Try again.");
        }
        return { arrangement, part, metadata };
      },
    };
  }

  private async makeOne(
    job: MusicJob,
    audio: LyriaAudio | undefined,
    signal: AbortSignal | undefined,
  ): Promise<MusicGenerationResult> {
    const { audio: files, ...reply } = await this.runMusicJob(job, audio, signal);
    return { ...reply, audio: files[0]! };
  }

  private async runMusicJob(
    job: MusicJob,
    audio: LyriaAudio | undefined,
    signal: AbortSignal | undefined,
  ): Promise<MusicReply> {
    const body = new FormData();
    body.set(MUSIC_JOB_FIELD, JSON.stringify(job));
    if (audio) {
      if (audio.bytes.byteLength > MAX_MUSIC_UPLOAD_BYTES) {
        const megabytes = Math.floor(MAX_MUSIC_UPLOAD_BYTES / 1024 / 1024);
        throw new MusicGenerationError(
          `This audio is too long to send with a Composer plan, which takes up to ${megabytes} MB. Use a shorter part, or your own Gemini key.`,
        );
      }
      body.set(MUSIC_AUDIO_FIELD, new Blob([Buffer.from(audio.bytes)], { type: audio.mimeType }));
    }
    try {
      const response = await this.send("/api/ai/music", { method: "POST", body, signal });
      return await decodeMusicReply(await response.arrayBuffer());
    } catch (error) {
      if (signal?.aborted) {
        void this.stopMusic(job.requestId);
        throw new MusicCancelledError();
      }
      const again = isCutOff(error) ? await this.fetchMusicAgain(job.requestId, signal) : null;
      if (again) return again;
      const lost = toMusicConnectionError(error, "Composer's server");
      if (lost || !(error instanceof CloudError)) throw lost ?? error;
      throw new MusicGenerationError(error.message, { needsAccountPage: error.needsAccountPage });
    } finally {
      this.deps.onPaid?.();
    }
  }

  /** Music that was made while the connection was lost, or null. It asks for nothing new, so it is free. */
  private async fetchMusicAgain(
    requestId: string,
    signal: AbortSignal | undefined,
  ): Promise<MusicReply | null> {
    for (const delay of FETCH_AGAIN_DELAYS_MS) {
      try {
        await pause(delay, signal);
        const response = await this.send(musicPath(requestId), { signal });
        return await decodeMusicReply(await response.arrayBuffer());
      } catch (error) {
        if (signal?.aborted) {
          void this.stopMusic(requestId);
          throw new MusicCancelledError();
        }
        if (isCutOff(error) || (error instanceof CloudError && error.reason === "unreachable")) continue;
        if (error instanceof CloudError) return null;
        throw error;
      }
    }
    return null;
  }

  /** Closing the connection doesn't tell our server that someone pressed Stop. */
  private async stopMusic(requestId: string): Promise<void> {
    let problem: unknown;
    for (const delay of STOP_DELAYS_MS) {
      try {
        await pause(delay, undefined);
        await this.send(musicPath(requestId), { method: "DELETE" });
        return;
      } catch (error) {
        problem = error;
      }
    }
    console.error("Composer's server could not be told to stop:", problem);
  }

  private async send(path: string, init: RequestInit): Promise<Response> {
    let response: Response;
    try {
      const token = await this.deps.getAccessToken();
      if (!token) throw new CloudError("signed_out", "Sign in to Composer to use your credits.");
      const headers = new Headers(init.headers);
      headers.set("authorization", `Bearer ${token}`);
      response = await (this.deps.fetch ?? fetch)(new URL(path, this.deps.baseUrl), {
        ...init,
        headers,
      });
    } catch (error) {
      if (init.signal?.aborted || error instanceof CloudError) throw error;
      throw new CloudError(
        "unreachable",
        "Composer's server can't be reached. Check your internet connection and try again.",
        { cause: error },
      );
    }
    if (!response.ok) {
      const error = await toCloudError(response);
      this.deps.onRefused?.(error.reason);
      throw error;
    }
    return response;
  }
}
