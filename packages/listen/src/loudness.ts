/** Loudness of audio as heard, following ITU-R BS.1770. Expects 48 kHz audio. */

const SAMPLE_RATE = 48_000;
const STEP = SAMPLE_RATE / 10;
const STEPS_PER_BLOCK = 4;
const ABSOLUTE_GATE_LUFS = -70;
const RELATIVE_GATE_LU = -10;

type Biquad = { b0: number; b1: number; b2: number; a1: number; a2: number };

const HEAD_SHELF: Biquad = {
  b0: 1.53512485958697,
  b1: -2.69169618940638,
  b2: 1.19839281085285,
  a1: -1.69065929318241,
  a2: 0.73248077421585,
};
const LOW_CUT: Biquad = {
  b0: 1,
  b1: -2,
  b2: 1,
  a1: -1.99004745483398,
  a2: 0.99007225036621,
};

/** Summed energy of each 100 ms step after weighting. */
function weightedStepEnergies(channel: Float32Array, energies: Float64Array): void {
  let s1 = 0;
  let s2 = 0;
  let t1 = 0;
  let t2 = 0;
  for (let index = 0; index < channel.length; index += 1) {
    const x = channel[index]!;
    const y = HEAD_SHELF.b0 * x + s1;
    s1 = HEAD_SHELF.b1 * x - HEAD_SHELF.a1 * y + s2;
    s2 = HEAD_SHELF.b2 * x - HEAD_SHELF.a2 * y;
    const z = LOW_CUT.b0 * y + t1;
    t1 = LOW_CUT.b1 * y - LOW_CUT.a1 * z + t2;
    t2 = LOW_CUT.b2 * y - LOW_CUT.a2 * z;
    energies[Math.floor(index / STEP)]! += z * z;
  }
}

function toLufs(meanSquare: number): number {
  return -0.691 + 10 * Math.log10(meanSquare);
}

function mean(values: readonly number[]): number {
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

/** Integrated loudness in LUFS, or null for silence. Quiet gaps do not count. */
export function integratedLoudness(channels: readonly Float32Array[]): number | null {
  const length = channels[0]?.length ?? 0;
  if (length === 0) return null;
  const energies = new Float64Array(Math.ceil(length / STEP));
  for (const channel of channels) weightedStepEnergies(channel, energies);

  const blocks: number[] = [];
  const blockCount = Math.max(1, energies.length - STEPS_PER_BLOCK + 1);
  for (let start = 0; start < blockCount; start += 1) {
    const steps = energies.subarray(start, start + STEPS_PER_BLOCK);
    const samples = Math.min(STEPS_PER_BLOCK * STEP, length - start * STEP);
    blocks.push(steps.reduce((sum, energy) => sum + energy, 0) / samples);
  }

  const audible = blocks.filter((block) => toLufs(block) > ABSOLUTE_GATE_LUFS);
  if (audible.length === 0) return null;
  const gate = toLufs(mean(audible)) + RELATIVE_GATE_LU;
  return toLufs(mean(audible.filter((block) => toLufs(block) > gate)));
}

export function peakLevel(channels: readonly Float32Array[]): number {
  let peak = 0;
  for (const channel of channels) {
    for (const sample of channel) peak = Math.max(peak, Math.abs(sample));
  }
  return peak;
}
