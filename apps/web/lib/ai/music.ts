import "server-only";
import { after } from "next/server";

import { isMusicCancelledError, MusicCancelledError } from "@composer/ai-music/errors";
import { LYRIA_SONG_MODEL_ID } from "@composer/ai-music/lyria-limits";
import { directLyria, type LyriaService } from "@composer/ai-music/lyria-service";
import { LyriaUploadNeededError, type LyriaAudio, type LyriaSongSource } from "@composer/ai-music/lyria-song";
import { musicUsd } from "@composer/ai-music/music-provider";
import type { MusicGenerationResult } from "@composer/ai-music/result";
import {
  LYRIA_AUDIO_TYPES,
  MAX_MUSIC_UPLOAD_BYTES,
  MUSIC_AUDIO_FIELD,
  MUSIC_JOB_FIELD,
  musicJobSchema,
  type MusicJob,
} from "@composer/cloud/music-contract";
import { encodeMusicReply, type MusicReply } from "@composer/cloud/music-reply";

import { meter, requireAccountId, type MeteredRequest } from "./metering";
import { logAiFailure, Refusal } from "./refusal";

/**
 * Ends a job before Vercel would, which stops a route at its `maxDuration` and leaves the job unsettled.
 * Counts from the start of the upload, as Vercel does.
 */
const JOB_TIMEOUT_MS = 760_000;

const LYRIA_USD = musicUsd("lyria") ?? 0;

/** How many paid requests a job takes. A new part takes a third if Google blocks the second. */
const requestsOf = ({ job }: MusicJob) => (job === "addPart" ? { least: 2, most: 3 } : { least: 1, most: 1 });

async function readAudio(file: FormDataEntryValue | null): Promise<LyriaAudio | undefined> {
  if (file === null) return undefined;
  if (typeof file === "string") throw new Refusal("invalid");
  if (file.size > MAX_MUSIC_UPLOAD_BYTES) throw new Refusal("too_large");
  const mimeType = LYRIA_AUDIO_TYPES.find((type) => type === file.type);
  if (!mimeType) throw new Refusal("invalid");
  return { bytes: new Uint8Array(await file.arrayBuffer()), mimeType };
}

async function readMusicRequest(request: Request) {
  const form = await request.formData().catch(() => {
    throw new Refusal("invalid");
  });
  const audio = await readAudio(form.get(MUSIC_AUDIO_FIELD));
  try {
    const job = musicJobSchema.parse(JSON.parse(String(form.get(MUSIC_JOB_FIELD))));
    const needsAudio =
      job.job === "followReference" || job.job === "addPart" || ("song" in job && !job.song.songId);
    if (needsAudio === (audio !== undefined)) return { job, audio };
  } catch {
    // Refused below.
  }
  throw new Refusal("invalid");
}

const single = ({ audio, metadata, sections }: MusicGenerationResult): MusicReply => ({
  audio: [audio],
  metadata,
  sections,
});

/** An id that Google no longer knows ends in `uploadNeeded`. The app then sends the audio as a new job. */
const songSource = (
  song: Pick<LyriaSongSource, "songId" | "lyrics">,
  audio: LyriaAudio | undefined,
): LyriaSongSource => ({ ...song, ...(audio && { readAudio: async () => audio }) });

async function runJob(
  job: MusicJob,
  audio: LyriaAudio | undefined,
  lyria: LyriaService,
): Promise<MusicReply> {
  switch (job.job) {
    case "generate":
      return single(await lyria.generate(job));
    case "replaceSection":
      return single(await lyria.replaceSection({ ...job, song: songSource(job.song, audio) }));
    case "extend":
      return single(await lyria.extend({ ...job, song: songSource(job.song, audio) }));
    case "followReference":
      return single(await lyria.followReference({ ...job, reference: audio! }));
    case "addPart": {
      const { arrangement, part, metadata } = await lyria.addPart({ ...job, mix: audio!.bytes });
      return { audio: [arrangement, part], metadata };
    }
  }
}

/** Runs a job and settles it. Whoever cancels still pays for the requests that Google had accepted. */
async function runAndSettle(
  metered: MeteredRequest,
  { cancelled, outOfTime }: { cancelled: AbortSignal; outOfTime: AbortSignal },
  run: (send: typeof fetch) => Promise<MusicReply>,
  send: typeof fetch,
): Promise<MusicReply> {
  let accepted = 0;
  const countingSend: typeof fetch = async (url, init) => {
    if (cancelled.aborted) throw new MusicCancelledError();
    outOfTime.throwIfAborted();
    const signal = init?.signal ? AbortSignal.any([init.signal, outOfTime]) : outOfTime;
    // Google may also bill a request whose answer never came.
    accepted += 1;
    const response = await send(url, { ...init, signal });
    if (!response.ok) accepted -= 1;
    return response;
  };
  let succeeded = false;
  try {
    const reply = await run(countingSend);
    succeeded = true;
    return reply;
  } finally {
    await metered.settle({
      succeeded: succeeded || cancelled.aborted,
      usd: accepted * LYRIA_USD,
      usage: { requests: accepted },
    });
  }
}

async function reportMusicFailure(error: unknown): Promise<void> {
  if (isMusicCancelledError(error) || error instanceof LyriaUploadNeededError) return;
  await logAiFailure("A music request failed", error);
}

/** Makes music with Lyria, and charges it to whoever asked. The server keeps none of the audio. */
export async function makeMusic(request: Request, send: typeof fetch = fetch): Promise<Response> {
  const outOfTime = AbortSignal.timeout(JOB_TIMEOUT_MS);
  const accountId = await requireAccountId(request);
  const { job, audio } = await readMusicRequest(request);
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error("Music needs GEMINI_API_KEY. apps/web/README.md says how to set it up.");

  if (outOfTime.aborted) throw new Refusal("too_slow");
  const { least, most } = requestsOf(job);
  const metered = await meter(request, accountId, {
    kind: "music",
    provider: "lyria",
    model: LYRIA_SONG_MODEL_ID,
    leastUsd: least * LYRIA_USD,
    mostUsd: most * LYRIA_USD,
  });
  const running = runAndSettle(
    metered,
    { cancelled: request.signal, outOfTime },
    (countingSend) => runJob(job, audio, directLyria({ apiKey, fetch: countingSend, failuresAreFree: true })),
    send,
  );
  // The reply carries a failure to the app, so nothing else hears of it.
  after(() => running.catch(reportMusicFailure));
  return new Response(encodeMusicReply(running), {
    headers: { "content-type": "application/octet-stream", "cache-control": "no-store" },
  });
}
