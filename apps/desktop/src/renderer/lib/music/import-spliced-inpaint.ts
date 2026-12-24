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

/**
 * Stages a copy of the source asset in which only `replaceRangeMs` is edited,
 * and discards the provider's full-track version.
 */
export async function importSplicedInpaint(input: {
  sourceAssetPath: string;
  edited: ImportedAudioFile & {
    generationSuccess: MusicGenerationSuccessMetadata;
  };
  replaceRangeMs: InpaintMillisecondRange;
  projectGeneration: number;
}): Promise<ImportedAudioFile> {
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
    const wav = await spliceEditedRangeToWavInWorker({
      original,
      edited,
      sampleRate: LYRIA_SAMPLE_RATE,
      ...input.replaceRangeMs,
    });
    const spliced = await window.composer.files.importAudioData(
      input.edited.name.replace(/\.[^.]+$/, "") + ".wav",
      wav,
      { projectGeneration: input.projectGeneration },
    );
    // The song ID names Lyria's own full version, which can differ a little from
    // this splice. The next edit still continues from it, because Lyria rejects
    // uploads with vocals, and only the edited bars of that edit are used too.
    return { ...spliced, generationSuccess: input.edited.generationSuccess };
  } catch (error) {
    const reason = error instanceof Error ? ` ${error.message}` : "";
    throw new MusicGenerationError(
      `The edit could not be placed into the clip, so the clip is unchanged.${reason}`,
    );
  } finally {
    await window.composer.files
      .deleteStagedAsset(input.edited.assetPath, {
        projectGeneration: input.projectGeneration,
      })
      .catch(() => undefined);
  }
}
