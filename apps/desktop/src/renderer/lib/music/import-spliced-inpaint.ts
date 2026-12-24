import type { ImportedAudioFile } from "../../../shared/ipc";
import { MusicGenerationError } from "@composer/desktop/shared/music-generation-failure";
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

/**
 * Stages a copy of the source asset in which only `replaceRangeMs` is edited,
 * and discards the provider's full-track version.
 */
export async function importSplicedInpaint(input: {
  sourceAssetPath: string;
  edited: EditedAudioFile;
  replaceRangeMs: InpaintMillisecondRange;
  projectGeneration: number;
}): Promise<ImportedAudioFile> {
  const { file } = await replaceEditedAudio({
    ...input,
    failure: "The edit could not be placed into the clip, so the clip is unchanged.",
    rework: async (original, edited) => ({
      wav: await spliceEditedRangeToWavInWorker({
        original,
        edited,
        sampleRate: LYRIA_SAMPLE_RATE,
        ...input.replaceRangeMs,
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
    await window.composer.files
      .deleteStagedAsset(input.edited.assetPath, {
        projectGeneration: input.projectGeneration,
      })
      .catch(() => undefined);
  }
}
