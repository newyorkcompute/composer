import { z } from "zod";

/** Max sends per source track (midi/audio). */
export const MAX_TRACK_SENDS = 4;

const idSchema = z.string().trim().min(1).max(128);
const finiteNumber = z.number().finite();

/**
 * Per-track send to a shared aux return.
 * Gain is linear 0–2 (1 = unity), matching track volume.
 */
export interface TrackSend {
  id: string;
  /** Destination must be an aux track. */
  destTrackId: string;
  gain: number;
  preFader: boolean;
  muted: boolean;
}

export const trackSendSchema = z
  .object({
    id: idSchema,
    destTrackId: idSchema,
    gain: finiteNumber.min(0).max(2),
    preFader: z.boolean(),
    muted: z.boolean(),
  })
  .strict();

export const trackSendsSchema = z.array(trackSendSchema).max(MAX_TRACK_SENDS);

export function createSendId(prefix = "send"): string {
  return `${prefix}-${crypto.randomUUID()}`;
}

export function createDefaultTrackSends(): TrackSend[] {
  return [];
}

export function createTrackSend(
  destTrackId: string,
  overrides?: Partial<Omit<TrackSend, "id" | "destTrackId">>,
): TrackSend {
  return {
    id: createSendId(),
    destTrackId,
    gain: overrides?.gain ?? 0.5,
    preFader: overrides?.preFader ?? false,
    muted: overrides?.muted ?? false,
  };
}

export function cloneTrackSends(sends: readonly TrackSend[]): TrackSend[] {
  return sends.map((send) => ({ ...send }));
}

export function normalizeTrackSends(value: unknown): TrackSend[] {
  const parsed = trackSendsSchema.safeParse(value);
  if (parsed.success) return cloneTrackSends(parsed.data);
  return createDefaultTrackSends();
}

export function clampSendGain(value: number): number | null {
  if (!Number.isFinite(value)) return null;
  return Math.min(2, Math.max(0, value));
}

export function trackSendsPlaybackSignature(sends: readonly TrackSend[]): string {
  return sends
    .map(
      (send) =>
        `${send.id}>${send.destTrackId}:g=${send.gain}:pre=${send.preFader ? 1 : 0}:m=${send.muted ? 1 : 0}`,
    )
    .join("|");
}

export function trackSendsEqual(a: readonly TrackSend[], b: readonly TrackSend[]): boolean {
  return trackSendsPlaybackSignature(a) === trackSendsPlaybackSignature(b);
}

/** Drop sends whose destination was removed; keep order otherwise. */
export function scrubTrackSendsForRemovedTracks(
  sends: readonly TrackSend[],
  removedTrackIds: ReadonlySet<string>,
): TrackSend[] {
  if (removedTrackIds.size === 0) return cloneTrackSends(sends);
  return sends.filter((send) => !removedTrackIds.has(send.destTrackId)).map((send) => ({ ...send }));
}
