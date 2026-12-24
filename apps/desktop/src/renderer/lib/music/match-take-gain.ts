import { integratedLoudness, peakLevel } from "@composer/listen/loudness";

const MAX_GAIN = 4;

export interface MatchTakeGainInput {
  /** What the clip plays now, and the gain it plays with. */
  reference: Float32Array[];
  referenceGain: number;
  take: Float32Array[];
}

/** Gain that makes a new take as loud as the one it is compared with. */
export function matchTakeGain({
  reference,
  referenceGain,
  take,
}: MatchTakeGainInput): number {
  const target = integratedLoudness(reference);
  const loudness = integratedLoudness(take);
  if (target === null || loudness === null) return referenceGain;
  const gain = referenceGain * 10 ** ((target - loudness) / 20);
  // Never turn a take up into clipping that the current one does not have.
  const headroom = Math.max(1, peakLevel(reference) * referenceGain);
  return Math.min(gain, MAX_GAIN, headroom / peakLevel(take));
}
