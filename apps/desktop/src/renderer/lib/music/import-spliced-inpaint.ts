import { cleanupStagedAsset } from "@/lib/music/cleanup-staged-asset";
import type { ImportedAudioFile } from "../../../shared/ipc";
import { MusicGenerationError } from "@composer/ai-music/errors";
import type { InpaintMillisecondRange } from "@composer/desktop/shared/music-inpaint-range";
import type { MusicGenerationSuccessMetadata } from "@composer/song/music-generation-provenance";
import {
  decodeAssetChannels,
  decodeChannels,
  LYRIA_SAMPLE_RATE,
} from "./decode-asset-channels";
import { spliceEditedRangeToWavInWorker } from "./splice-edited-range-to-wav";

type EditedAudioFile = ImportedAudioFile & {
  generationSuccess: MusicGenerationSuccessMetadata;
};

/** Keeps the last fraction of a millisecond that a clip plays, which a window in whole ones leaves out. */
const WINDOW_END_PADDING_MS = 1;

/**
 * Stages a copy of the source asset in which only `replaceRangeMs` is edited,
 * and discards the provider's own version. With `returnedWindowMs`, the copy is only
 * that part of the source, so that it stays in step with the provider's song.
 */
export async function importSplicedInpaint(input: {
  sourceAssetPath: string;
  edited: EditedAudioFile;
  /** In the source asset, like `returnedWindowMs`. */
  replaceRangeMs: InpaintMillisecondRange;
  /** The part of the source that the provider returned, if not all of it. */
  returnedWindowMs?: InpaintMillisecondRange;
  projectGeneration: number;
}): Promise<EditedAudioFile> {
  const { replaceRangeMs, returnedWindowMs } = input;
  const startMs = returnedWindowMs?.startMs ?? 0;
  const samplesPerMs = LYRIA_SAMPLE_RATE / 1000;
  const { file } = await replaceEditedAudio({
    ...input,
    failure: "The edit could not be placed into the clip, so the clip is unchanged.",
    rework: async (original, edited) => ({
      wav: await spliceEditedRangeToWavInWorker({
        original: returnedWindowMs
          ? original.map((channel) =>
              channel.slice(
                startMs * samplesPerMs,
                (returnedWindowMs.endMs + WINDOW_END_PADDING_MS) * samplesPerMs,
              ),
            )
          : original,
        edited,
        sampleRate: LYRIA_SAMPLE_RATE,
        startMs: replaceRangeMs.startMs - startMs,
        endMs: replaceRangeMs.endMs - startMs,
      }),
    }),
  });
  return file;
}

/**
 * Combines a clip's file with the version a music service made of it, stages the
 * result, and discards the service's own file.
 */
export async function replaceEditedAudio<Reworked extends { wav: Uint8Array }>(input: {
  sourceAssetPath: string;
  edited: EditedAudioFile;
  projectGeneration: number;
  /** What to tell the user when it does not work. */
  failure: string;
  rework: (original: Float32Array[], edited: Float32Array[]) => Promise<Reworked>;
}): Promise<{ file: EditedAudioFile; reworked: Reworked }> {
  try {
    const [original, edited] = await Promise.all([
      decodeAssetChannels(input.sourceAssetPath),
      // Used once and then deleted, so it stays out of the session cache.
      fetch(input.edited.url)
        .then((response) => {
          if (!response.ok) throw new Error("Could not read the edited audio.");
          return response.arrayBuffer();
        })
        .then(decodeChannels),
    ]);
    const reworked = await input.rework(original, edited);
    const staged = await window.composer.files.importAudioData(
      input.edited.name.replace(/\.[^.]+$/, "") + ".wav",
      reworked.wav,
      { projectGeneration: input.projectGeneration },
    );
    // The song ID names the service's own full version, which can differ a little
    // from this one. The next edit still continues from it, because Lyria rejects
    // uploads with vocals, and only the new bars of that edit are used too.
    return {
      file: { ...staged, generationSuccess: input.edited.generationSuccess },
      reworked,
    };
  } catch (error) {
    const reason = error instanceof Error ? ` ${error.message}` : "";
    throw new MusicGenerationError(`${input.failure}${reason}`);
  } finally {
    await cleanupStagedAsset(input.edited.assetPath, input.projectGeneration);
  }
}
