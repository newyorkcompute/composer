import * as Tone from "tone";
import type { CompressorInsert } from "@composer/desktop/shared/track-inserts";

/**
 * Sidechain ducker used when the compressor insert has an external key track.
 * Tone.Compressor has no sidechain input (DynamicsCompressorNode limitation),
 * so we approximate Logic-style keying with a Follower → Scale → Gain path.
 */
export type SidechainDucker = {
  /** Audio to be ducked. */
  input: Tone.Gain;
  /** Ducked audio out. */
  output: Tone.Gain;
  /** Connect the key/source track tap here. */
  sidechainInput: Tone.Gain;
  syncParams: (params: Pick<
    CompressorInsert,
    "thresholdDb" | "ratio" | "attackSeconds" | "releaseSeconds"
  >) => void;
  dispose: () => void;
};

function smoothingSeconds(params: Pick<CompressorInsert, "attackSeconds" | "releaseSeconds">): number {
  // Follower has a single smoothing time; blend attack/release.
  return Math.min(1, Math.max(0.001, (params.attackSeconds + params.releaseSeconds) / 2));
}

function minGainFromRatio(ratio: number): number {
  if (!Number.isFinite(ratio) || ratio <= 1) return 1;
  return 1 / ratio;
}

/**
 * Map threshold into key pre-gain so hotter keys duck earlier.
 * thresholdDb is typically negative; lower threshold → more key gain.
 */
function keyGainFromThreshold(thresholdDb: number): number {
  if (!Number.isFinite(thresholdDb)) return 1;
  // -18 dB default → unity; each 6 dB lower doubles key sensitivity.
  return Tone.dbToGain((-thresholdDb - 18) * 0.5);
}

export function createSidechainDucker(
  params: Pick<
    CompressorInsert,
    "thresholdDb" | "ratio" | "attackSeconds" | "releaseSeconds"
  >,
): SidechainDucker {
  const input = new Tone.Gain(1);
  const output = new Tone.Gain(1);
  const duckGain = new Tone.Gain(1);
  const sidechainInput = new Tone.Gain(keyGainFromThreshold(params.thresholdDb));
  const follower = new Tone.Follower(smoothingSeconds(params));
  const scale = new Tone.Scale(1, minGainFromRatio(params.ratio));

  sidechainInput.connect(follower);
  follower.connect(scale);
  scale.connect(duckGain.gain);
  input.connect(duckGain);
  duckGain.connect(output);

  return {
    input,
    output,
    sidechainInput,
    syncParams(next) {
      follower.smoothing = smoothingSeconds(next);
      sidechainInput.gain.value = keyGainFromThreshold(next.thresholdDb);
      scale.min = 1;
      scale.max = minGainFromRatio(next.ratio);
    },
    dispose() {
      try {
        sidechainInput.disconnect();
        follower.disconnect();
        scale.disconnect();
        input.disconnect();
        duckGain.disconnect();
      } catch {
        // Already torn down.
      }
      sidechainInput.dispose();
      follower.dispose();
      scale.dispose();
      duckGain.dispose();
      input.dispose();
      output.dispose();
    },
  };
}
