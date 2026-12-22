import type { InpaintMillisecondRange } from "@composer/desktop/shared/music-inpaint-range";
import { LYRIA_MIN_UPLOAD_MS } from "@composer/desktop/shared/music-provider";
import { encodeWavFromChannels } from "@/lib/audio/encode-wav";
import { decodeAssetChannels, LYRIA_SAMPLE_RATE } from "./decode-asset-channels";

export interface StagedReferenceUpload {
  assetPath: string;
  /** The selected audio, relative to the staged file. */
  referenceRangeMs: InpaintMillisecondRange;
}

/** Widens a range to the shortest upload Lyria accepts, inside the source. */
export function resolveUploadRangeMs(
  range: InpaintMillisecondRange,
  sourceDurationMs: number,
): InpaintMillisecondRange {
  const endMs = Math.min(
    sourceDurationMs,
    Math.max(range.endMs, range.startMs + LYRIA_MIN_UPLOAD_MS),
  );
  const startMs = Math.max(
    0,
    Math.min(range.startMs, endMs - LYRIA_MIN_UPLOAD_MS),
  );
  return { startMs, endMs };
}

/**
 * Stages a WAV holding only the selected reference, so the rest of the file is
 * never uploaded. The caller deletes it after the request.
 */
export async function stageReferenceUpload(input: {
  assetPath: string;
  referenceRangeMs: InpaintMillisecondRange;
  projectGeneration: number;
}): Promise<StagedReferenceUpload> {
  const channels = await decodeAssetChannels(input.assetPath);
  const toSample = (ms: number) => Math.round((ms * LYRIA_SAMPLE_RATE) / 1000);
  const sourceDurationMs = Math.floor(
    ((channels[0]?.length ?? 0) * 1000) / LYRIA_SAMPLE_RATE,
  );
  const upload = resolveUploadRangeMs(input.referenceRangeMs, sourceDurationMs);
  const wav = encodeWavFromChannels({
    sampleRate: LYRIA_SAMPLE_RATE,
    numberOfChannels: channels.length,
    channelData: channels.map((channel) =>
      channel.slice(toSample(upload.startMs), toSample(upload.endMs)),
    ),
  });
  const { assetPath } = await window.composer.files.importAudioData(
    "lyria-reference-upload.wav",
    wav,
    { projectGeneration: input.projectGeneration },
  );
  return {
    assetPath,
    referenceRangeMs: {
      startMs: input.referenceRangeMs.startMs - upload.startMs,
      endMs:
        Math.min(input.referenceRangeMs.endMs, upload.endMs) - upload.startMs,
    },
  };
}
