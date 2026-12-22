import type { ImportedAudioFile } from "../../../shared/ipc";
import { MusicGenerationError } from "@composer/desktop/shared/music-generation-failure";
import type { InpaintMillisecondRange } from "@composer/desktop/shared/music-inpaint-range";
import type { MusicGenerationSuccessMetadata } from "@composer/desktop/shared/music-generation-provenance";
import { assetByteCache } from "@/lib/audio/asset-byte-cache";
import { spliceEditedRangeToWavInWorker } from "./splice-edited-range-to-wav";

const SPLICE_SAMPLE_RATE = 48_000;

async function decodeChannels(bytes: ArrayBuffer): Promise<Float32Array[]> {
  const context = new OfflineAudioContext(1, 1, SPLICE_SAMPLE_RATE);
  const buffer = await context.decodeAudioData(bytes);
  return Array.from({ length: buffer.numberOfChannels }, (_, channel) =>
    buffer.getChannelData(channel),
  );
}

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
      assetByteCache
        .fetchBytes(assetByteCache.getNamespace(), input.sourceAssetPath)
        .then(decodeChannels),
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
      sampleRate: SPLICE_SAMPLE_RATE,
      ...input.replaceRangeMs,
    });
    const spliced = await window.composer.files.importAudioData(
      input.edited.name.replace(/\.[^.]+$/, "") + ".wav",
      wav,
      { projectGeneration: input.projectGeneration },
    );
    // The song ID names Lyria's own full re-creation. Dropping it makes the next
    // edit start from what the user actually hears.
    const { providerSongId: _unsplicedSongId, ...generationSuccess } =
      input.edited.generationSuccess;
    return { ...spliced, generationSuccess };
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
