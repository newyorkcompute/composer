import type { WavSampleFormat } from "./encode-wav";
import type { BarRange } from "@composer/song";
import { MASTER_CHANNEL_ID, MASTER_CHANNEL_NAME } from "@composer/song/mix-channels";

export type BounceEffectWarning = {
  trackId: string;
  /** What people call the device. */
  name: string;
  message: string;
};

/** Safe user-facing summary for export confirm dialogs. */
export function summarizeBounceEffectWarnings(
  warnings: readonly BounceEffectWarning[],
  channels: readonly { id: string; name: string }[],
): string {
  if (warnings.length === 0) return "";

  const channelNames = new Map([
    [MASTER_CHANNEL_ID, MASTER_CHANNEL_NAME],
    ...channels.map(({ id, name }) => [id, name] as const),
  ]);
  const labels = warnings.map(({ trackId, name }) =>
    `${name} on ${channelNames.get(trackId) ?? "Track"}`,
  );
  const uniqueParts = [...new Set(labels)];
  const listed = uniqueParts.slice(0, 5).join(", ");
  const overflow =
    uniqueParts.length > 5 ? ` and ${uniqueParts.length - 5} more` : "";
  return `Some insert effects failed during bounce and were bypassed (${listed}${overflow}). Save anyway?`;
}

export class BounceCancelledError extends Error {
  constructor() {
    super("Bounce cancelled");
    this.name = "BounceCancelledError";
  }
}

export type BouncePhase = "loading" | "rendering" | "encoding";

export type BounceProgress = {
  phase: BouncePhase;
  /** Overall 0–1 progress across phases. */
  progress: number;
  trackIndex?: number;
  trackCount?: number;
  trackName?: string;
};

export type SongExportOptions = {
  signal?: AbortSignal;
  onProgress?: (progress: BounceProgress) => void;
  sampleRate?: number;
  /**
   * Only these bars, with what still rings on from the ones before. They end right on the bar
   * line, so that they can loop.
   */
  bars?: BarRange;
  /** Only stems can be float, because the song is limited to what fits in 16 bits. */
  stemFormat?: WavSampleFormat;
  /** The only track to make a stem of. Its plugins can still listen to the others. */
  stemTrackId?: string;
};

export type BounceResult = {
  wav: Uint8Array;
  durationSeconds: number;
  missingAssets: readonly string[];
  sampleRate: number;
  effectWarnings: readonly BounceEffectWarning[];
};

export type StemBounceResult = {
  trackId: string;
  fileName: string;
  wav: Uint8Array;
  durationSeconds: number;
  missingAssets: readonly string[];
  effectWarnings: readonly BounceEffectWarning[];
};

export interface RenderedMixes {
  mixes: readonly AudioBuffer[];
  missingAssets: readonly string[];
}
