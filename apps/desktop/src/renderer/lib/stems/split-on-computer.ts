import { MusicGenerationError } from "@composer/ai-music/errors";
import { MAX_IMPORT_FILE_BYTES } from "@composer/desktop/shared/import-limits";
import type { MusicStemSeparationSuccess } from "@composer/desktop/shared/music-stem-separation-schema";
import { STEM_MODEL_FILES } from "@composer/desktop/shared/stem-model";
import { assetByteCache } from "@/lib/audio/asset-byte-cache";
import { cleanupStagedAsset } from "@/lib/music/cleanup-staged-asset";
import { decodeChannels } from "@/lib/music/decode-asset-channels";
import {
  invokeTrackedMusicRequest,
  isMusicCancelledError,
  MusicCancelledError,
  unwrapMusicIpcResult,
} from "@/lib/music/music-ipc";
import { isMusicRequestTracked } from "@/lib/music/music-request-tracker";
import { STEM_SAMPLE_RATE, type StereoAudio } from "./split-stems";
import type { SplitStemsInput, SplitStemsOutput } from "./split-stems.worker";
import { downloadStemModel, stopStemModelDownload } from "./stem-model-download";
import { setStemProgress } from "./stem-progress";

/** Each stem is a stereo 16-bit file, and has to fit through the import. */
const MAX_SAMPLES = Math.floor((MAX_IMPORT_FILE_BYTES - 44) / 4);

const STOP_CHECK_MS = 200;

/** Rejects as soon as the user stops, even while the work itself says nothing. */
function untilStopped<Result>(work: Promise<Result>, assertActive: () => void): Promise<Result> {
  let stopCheck: number | undefined;
  const stopped = new Promise<never>((_resolve, reject) => {
    stopCheck = window.setInterval(() => {
      try {
        assertActive();
      } catch (error) {
        reject(error);
      }
    }, STOP_CHECK_MS);
  });
  return Promise.race([work, stopped]).finally(() => window.clearInterval(stopCheck));
}

/** The model's files, downloaded the first time. Stop ends that download too. */
async function loadModel(requestId: string, assertActive: () => void): Promise<Uint8Array[]> {
  try {
    await untilStopped(downloadStemModel(), assertActive);
  } catch (error) {
    if (isMusicCancelledError(error)) stopStemModelDownload();
    throw error;
  }
  const files: Uint8Array[] = [];
  for (const index of STEM_MODEL_FILES.keys()) {
    assertActive();
    files.push(
      unwrapMusicIpcResult<Uint8Array>(
        // react-doctor-disable-next-line react-doctor/async-await-in-loop -- one after the other, so that Stop ends the loading
        await window.composer.music.stemModelFile({ requestId, index }),
      ),
    );
  }
  assertActive();
  return files;
}

async function readStereo(assetPath: string): Promise<StereoAudio> {
  const bytes = await assetByteCache.fetchBytes(assetByteCache.getNamespace(), assetPath);
  const [left, right] = await decodeChannels(bytes, STEM_SAMPLE_RATE);
  if (!left?.length) throw new MusicGenerationError("This clip has no audio to split.");
  if (left.length > MAX_SAMPLES) {
    const minutes = Math.floor(MAX_SAMPLES / STEM_SAMPLE_RATE / 60);
    throw new MusicGenerationError(
      `Only files of up to ${minutes} minutes can be split on this computer. ElevenLabs can split longer ones.`,
    );
  }
  return [left, right ?? left];
}

type Stems = Extract<SplitStemsOutput, { kind: "done" }>["stems"];

function runSplit(
  input: SplitStemsInput,
  onProgress: (fraction: number) => void,
  assertActive: () => void,
): Promise<Stems> {
  const worker = new Worker(new URL("./split-stems.worker.ts", import.meta.url), {
    type: "module",
  });
  const split = new Promise<Stems>((resolve, reject) => {
    worker.onmessage = ({ data }: MessageEvent<SplitStemsOutput>) =>
      data.kind === "done" ? resolve(data.stems) : onProgress(data.fraction);
    worker.onerror = (event) => reject(new Error(event.message));
    worker.postMessage(input, [
      ...input.modelFiles.map(({ buffer }) => buffer as ArrayBuffer),
      ...new Set(input.mix.map(({ buffer }) => buffer as ArrayBuffer)),
    ]);
  });
  // Without a graphics card, the worker can be silent for half a minute.
  return untilStopped(split, assertActive).finally(() => worker.terminate());
}

/** Gets the model, the first time from the internet, and splits the audio. Shows how far it is. */
async function splitWithProgress(
  requestId: string,
  input: Omit<SplitStemsInput, "modelFiles">,
  assertActive: () => void,
): Promise<Stems> {
  const modelFiles = await loadModel(requestId, assertActive);
  const showSplit = (fraction: number) => setStemProgress({ split: { requestId, fraction } });
  const stems = await runSplit({ ...input, modelFiles }, showSplit, assertActive);
  assertActive();
  return stems;
}

function trackSplit<Result>(
  run: (requestId: string, assertActive: () => void) => Promise<Result>,
): Promise<Result> {
  const requestId = crypto.randomUUID();
  const assertActive = () => {
    if (!isMusicRequestTracked(requestId)) throw new MusicCancelledError();
  };
  return invokeTrackedMusicRequest(requestId, async () => {
    setStemProgress({ split: { requestId, fraction: 0 } });
    try {
      return await run(requestId, assertActive);
    } finally {
      setStemProgress({ split: null });
    }
  });
}

/** Splits audio at `STEM_SAMPLE_RATE`, which this uses up, and adds nothing to the project. */
export function splitSamples(mix: StereoAudio): Promise<Stems> {
  return trackSplit((requestId, assertActive) =>
    splitWithProgress(requestId, { mix, vocalsOnly: false }, assertActive),
  );
}

/** Splits a file into stems without uploading it. The first time, this downloads the model. */
export function splitOnComputer(request: {
  assetPath: string;
  vocalsOnly?: boolean;
  projectGeneration: number;
}): Promise<MusicStemSeparationSuccess> {
  const { assetPath, vocalsOnly = false, projectGeneration } = request;
  return trackSplit(async (requestId, assertActive) => {
    const stems: MusicStemSeparationSuccess["stems"] = [];
    try {
      const mix = await readStereo(assetPath);
      const wavs = await splitWithProgress(requestId, { mix, vocalsOnly }, assertActive);
      for (const { label, wav } of wavs) {
        // react-doctor-disable-next-line react-doctor/async-await-in-loop -- a stop or failure has to know which files to delete
        const imported = await window.composer.files.importAudioData(
          `${label.toLowerCase()}.wav`,
          wav,
          { projectGeneration, madeFrom: assetPath },
        );
        stems.push({
          name: imported.name,
          assetPath: imported.assetPath,
          url: imported.url,
          stemLabel: label,
        });
        assertActive();
      }
      return { stems, clientRequestId: requestId };
    } catch (error) {
      await Promise.all(
        stems.map((stem) => cleanupStagedAsset(stem.assetPath, projectGeneration)),
      );
      throw error;
    }
  });
}
