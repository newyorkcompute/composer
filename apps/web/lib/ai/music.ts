import "server-only";
import { after } from "next/server";

import { isMusicCancelledError, isMusicGenerationError, MusicCancelledError } from "@composer/ai-music/errors";
import { LYRIA_SONG_MODEL_ID } from "@composer/ai-music/lyria-limits";
import { directLyria, type LyriaService } from "@composer/ai-music/lyria-service";
import { LyriaUploadNeededError, type LyriaAudio, type LyriaSongSource } from "@composer/ai-music/lyria-song";
import { musicRequestIdSchema } from "@composer/ai-music/music-generation-schema";
import { musicUsd } from "@composer/ai-music/music-provider";
import { ELEVENLABS_MUSIC_MODEL_ID } from "@composer/song/music-generation-provenance";
import type { MusicGenerationResult } from "@composer/ai-music/result";
import {
  LYRIA_AUDIO_TYPES,
  MAX_MUSIC_UPLOAD_BYTES,
  MUSIC_AUDIO_FIELD,
  MUSIC_JOB_FIELD,
  musicJobSchema,
  type ElevenLabsSongJob,
  type MusicJob,
} from "@composer/cloud/music-contract";
import { encodeMusicReply, type MusicReply } from "@composer/cloud/music-reply";

import { creditsPayElevenLabs, writeElevenLabsSong } from "./elevenlabs-song";
import { KeptReply } from "./kept-reply";
import { meter, requireAccountId, type MeteredRequest } from "./metering";
import { readForm } from "./read-request";
import { logAiFailure, Refusal } from "./refusal";

/**
 * Ends a job before Vercel would, which stops a route at its `maxDuration` and leaves the job unsettled.
 * Counts from the start of the upload, as Vercel does.
 */
const JOB_TIMEOUT_MS = 760_000;

/** The description of the job comes on top of the audio. */
const MAX_BODY_BYTES = MAX_MUSIC_UPLOAD_BYTES + 500_000;

const MUSIC_HEADERS = { "content-type": "application/octet-stream", "cache-control": "no-store" };

/** Who does a job, what each paid request costs, and how many it takes. */
function planOf(job: MusicJob) {
  if (job.job === "elevenLabsSong") {
    const usd = musicUsd("elevenlabs", { lengthMs: job.musicLengthMs });
    return { provider: "elevenlabs", model: ELEVENLABS_MUSIC_MODEL_ID, usd: usd ?? 0, least: 1, most: 1 };
  }
  // A new part takes a third request if Google blocks the second.
  const requests = job.job === "addPart" ? { least: 2, most: 3 } : { least: 1, most: 1 };
  return { provider: "lyria", model: LYRIA_SONG_MODEL_ID, usd: musicUsd("lyria") ?? 0, ...requests };
}

async function readAudio(file: FormDataEntryValue | null): Promise<LyriaAudio | undefined> {
  if (file === null) return undefined;
  if (typeof file === "string") throw new Refusal("invalid");
  if (file.size > MAX_MUSIC_UPLOAD_BYTES) throw new Refusal("too_large");
  const mimeType = LYRIA_AUDIO_TYPES.find((type) => type === file.type);
  if (!mimeType) throw new Refusal("invalid");
  return { bytes: new Uint8Array(await file.arrayBuffer()), mimeType };
}

async function readMusicRequest(request: Request) {
  const form = await readForm(request, MAX_BODY_BYTES);
  const audio = await readAudio(form.get(MUSIC_AUDIO_FIELD));
  let cause: unknown;
  try {
    const job = musicJobSchema.parse(JSON.parse(String(form.get(MUSIC_JOB_FIELD))));
    const needsAudio =
      job.job === "followReference" || job.job === "addPart" || ("song" in job && !job.song.songId);
    if (needsAudio === (audio !== undefined)) return { job, audio };
  } catch (error) {
    cause = error;
  }
  throw new Refusal("invalid", { cause });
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

async function runLyriaJob(
  job: Exclude<MusicJob, ElevenLabsSongJob>,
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
      const { arrangement, part, metadata } = await lyria.addPart({ ...job, mix: audio! });
      return { audio: part ? [arrangement, part] : [arrangement], metadata };
    }
  }
}

type MeteredSend = {
  send: typeof fetch;
  /** Takes back the last request, because the service won't bill it. */
  onBlockedReply: () => void;
};

function runJob(job: MusicJob, audio: LyriaAudio | undefined, { send, onBlockedReply }: MeteredSend): Promise<MusicReply> {
  if (job.job === "elevenLabsSong") return writeElevenLabsSong(job, send).then(single);
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error("Lyria needs GEMINI_API_KEY. apps/web/README.md says how to set it up.");
  return runLyriaJob(job, audio, directLyria({ apiKey, fetch: send, failuresAreFree: true, onBlockedReply }));
}

/** Runs a job and settles it. Whoever stops it still pays for the requests that were accepted. */
async function runAndSettle(
  metered: MeteredRequest,
  { usd, isStopped, outOfTime }: { usd: number; isStopped: () => Promise<boolean>; outOfTime: AbortSignal },
  run: (metered: MeteredSend) => Promise<MusicReply>,
  send: typeof fetch,
): Promise<MusicReply> {
  let accepted = 0;
  let stopped = false;
  const countingSend: typeof fetch = async (url, init) => {
    stopped = await isStopped();
    if (stopped) throw new MusicCancelledError();
    outOfTime.throwIfAborted();
    const signal = init?.signal ? AbortSignal.any([init.signal, outOfTime]) : outOfTime;
    // The service may also bill a request whose answer never came.
    accepted += 1;
    const response = await send(url, { ...init, signal });
    if (!response.ok) accepted -= 1;
    return response;
  };
  let succeeded = false;
  try {
    const reply = await run({
      send: countingSend,
      onBlockedReply: () => {
        accepted -= 1;
      },
    });
    succeeded = true;
    return reply;
  } finally {
    await metered.settle({
      succeeded: succeeded || stopped,
      usd: accepted * usd,
      usage: { requests: accepted },
    });
  }
}

async function reportMusicFailure(error: unknown): Promise<void> {
  if (isMusicCancelledError(error) || error instanceof LyriaUploadNeededError) return;
  // Only a plain code, because a message can repeat what someone asked for.
  const code = isMusicGenerationError(error) && /^\w{1,60}$/.test(error.code ?? "") ? ` (${error.code})` : "";
  await logAiFailure(`A music request failed${code}`, error);
}

const LOST_MUSIC = JSON.stringify({
  outcome: "failed",
  message: "The connection to Composer's server was lost before the music arrived. It may still be billed, so ask before making it again.",
});

function readKeptMusic(request: Request, accountId: string): KeptReply {
  const id = musicRequestIdSchema.safeParse(new URL(request.url).searchParams.get("requestId"));
  if (!id.success) throw new Refusal("invalid", { cause: id.error });
  return new KeptReply("music", accountId, id.data);
}

/** The reply to a music request again, or once it is ready. This never makes music, so it is free. */
export async function musicAgain(request: Request): Promise<Response> {
  const outOfTime = AbortSignal.timeout(JOB_TIMEOUT_MS);
  const reply = await readKeptMusic(request, await requireAccountId(request)).replay(outOfTime, `${LOST_MUSIC}\n`);
  if (!reply) throw new Refusal("not_kept");
  return new Response(reply, { headers: MUSIC_HEADERS });
}

/** Sends nothing more to the music service for a request. What it had already accepted is still paid for. */
export async function stopMusic(request: Request): Promise<Response> {
  const kept = readKeptMusic(request, await requireAccountId(request));
  await kept.stop();
  if (!(await kept.isStopped())) throw new Refusal("not_stopped");
  return new Response(null, { status: 204 });
}

/** Makes music, and charges it to whoever asked. */
export async function makeMusic(request: Request, send: typeof fetch = fetch): Promise<Response> {
  const outOfTime = AbortSignal.timeout(JOB_TIMEOUT_MS);
  const accountId = await requireAccountId(request);
  const { job, audio } = await readMusicRequest(request);
  if (job.job === "elevenLabsSong" && !creditsPayElevenLabs()) throw new Refusal("elevenlabs_off");

  if (outOfTime.aborted) throw new Refusal("too_slow");
  const { provider, model, usd, least, most } = planOf(job);
  const metered = await meter(request, accountId, {
    kind: "music",
    provider,
    model,
    leastUsd: least * usd,
    mostUsd: most * usd,
  });
  const kept = new KeptReply("music", accountId, job.requestId);
  await kept.start();
  const running = runAndSettle(
    metered,
    { usd, isStopped: () => kept.isStopped(), outOfTime },
    async (meteredSend) => runJob(job, audio, meteredSend),
    send,
  );
  // The reply carries a failure to the app, so nothing else hears of it.
  after(() => running.catch(reportMusicFailure));
  const keeping = kept.keep(encodeMusicReply(running));
  after(() => keeping);
  return new Response(encodeMusicReply(running), { headers: MUSIC_HEADERS });
}
