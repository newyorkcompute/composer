import { MASTER_CHANNEL_ID, MASTER_CHANNEL_NAME } from "@composer/song/mix-channels";
import { TRACK_INSERT_LABELS, type TrackInsertType } from "@composer/song/track-inserts";

export type BounceEffectWarning = {
  trackId: string;
  type: TrackInsertType;
  message: string;
};

function bounceEffectWarningKey(warning: BounceEffectWarning): string {
  return `${warning.trackId}:${warning.type}:${warning.message}`;
}

/** Collect a bounded bounce warning; dedupes by track, device type, and message. */
export function collectBounceEffectWarning(
  warnings: BounceEffectWarning[],
  seen: Set<string>,
  warning: BounceEffectWarning,
): void {
  const key = bounceEffectWarningKey(warning);
  if (seen.has(key)) return;
  seen.add(key);
  warnings.push(warning);
}

/** Dedupe bounce warnings from one or more renders. */
export function dedupeBounceEffectWarnings(
  warnings: readonly BounceEffectWarning[],
): BounceEffectWarning[] {
  const seen = new Set<string>();
  const deduped: BounceEffectWarning[] = [];
  for (const warning of warnings) {
    collectBounceEffectWarning(deduped, seen, warning);
  }
  return deduped;
}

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
  const parts = dedupeBounceEffectWarnings(warnings).map((warning) => {
    const trackName = channelNames.get(warning.trackId) ?? "Track";
    return `${TRACK_INSERT_LABELS[warning.type]} on ${trackName}`;
  });
  const uniqueParts = [...new Set(parts)];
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
  missingAssets: readonly string[];
  trackIndex?: number;
  trackCount?: number;
  trackId?: string;
  trackName?: string;
};

export type SongExportOptions = {
  signal?: AbortSignal;
  onProgress?: (progress: BounceProgress) => void;
  sampleRate?: number;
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
