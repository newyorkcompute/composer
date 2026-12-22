import type { ImportedAudioFile } from "../../../shared/ipc";
import { MusicGenerationError } from "@composer/desktop/shared/music-generation-failure";
import type { InpaintMillisecondRange } from "@composer/desktop/shared/music-inpaint-range";
import { assetByteCache } from "@/lib/audio/asset-byte-cache";
import { encodeWavFromChannels } from "@/lib/audio/encode-wav";
import { spliceEditedRange } from "./splice-edited-range";

const SPLICE_SAMPLE_RATE = 48_000;

async function decodeAssetChannels(assetPath: string): Promise<Float32Array[]> {
  const bytes = await assetByteCache.fetchBytes(
    assetByteCache.getNamespace(),
    assetPath,
  );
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
  edited: ImportedAudioFile;
  replaceRangeMs: InpaintMillisecondRange;
  projectGeneration: number;
}): Promise<ImportedAudioFile> {
  try {
    const [original, edited] = await Promise.all([
      decodeAssetChannels(input.sourceAssetPath),
      decodeAssetChannels(input.edited.assetPath),
    ]);
    const channelData = spliceEditedRange({
      original,
      edited,
      sampleRate: SPLICE_SAMPLE_RATE,
      ...input.replaceRangeMs,
    });
    const spliced = await window.composer.files.importAudioData(
      input.edited.name.replace(/\.[^.]+$/, "") + ".wav",
      encodeWavFromChannels({
        sampleRate: SPLICE_SAMPLE_RATE,
        numberOfChannels: channelData.length,
        channelData,
      }),
      { projectGeneration: input.projectGeneration },
    );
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
