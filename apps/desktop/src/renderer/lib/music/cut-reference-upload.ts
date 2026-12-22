import type { InpaintMillisecondRange } from "@composer/desktop/shared/music-inpaint-range";
import { MusicGenerationError } from "@composer/desktop/shared/music-generation-failure";
import { MIN_CONDITIONING_REFERENCE_RANGE_MS } from "@composer/desktop/shared/music-reference-conditioning-constants";
import type { MusicReferenceUpload } from "@composer/desktop/shared/music-reference-conditioning-schema";
import { LYRIA_MIN_UPLOAD_MS } from "@composer/desktop/shared/music-provider";
import { encodeWavFromChannels } from "@/lib/audio/encode-wav";
import { decodeAssetChannels, LYRIA_SAMPLE_RATE } from "./decode-asset-channels";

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

/** Cuts the selected reference out as WAV, so the rest is never uploaded. */
export async function cutReferenceUpload(
  assetPath: string,
  range: InpaintMillisecondRange,
): Promise<MusicReferenceUpload> {
  const channels = await decodeAssetChannels(assetPath);
  const toSample = (ms: number) => Math.round((ms * LYRIA_SAMPLE_RATE) / 1000);
  const sourceDurationMs = Math.floor(
    ((channels[0]?.length ?? 0) * 1000) / LYRIA_SAMPLE_RATE,
  );
  const selectedEndMs = Math.min(range.endMs, sourceDurationMs);
  if (selectedEndMs - range.startMs < MIN_CONDITIONING_REFERENCE_RANGE_MS) {
    throw new MusicGenerationError(
      "The selected bars are past the end of this clip's audio.",
    );
  }
  const upload = resolveUploadRangeMs(range, sourceDurationMs);
  return {
    wav: encodeWavFromChannels({
      sampleRate: LYRIA_SAMPLE_RATE,
      numberOfChannels: channels.length,
      channelData: channels.map((channel) =>
        channel.slice(toSample(upload.startMs), toSample(upload.endMs)),
      ),
    }),
    referenceRangeMs: {
      startMs: range.startMs - upload.startMs,
      endMs: selectedEndMs - upload.startMs,
    },
  };
}
