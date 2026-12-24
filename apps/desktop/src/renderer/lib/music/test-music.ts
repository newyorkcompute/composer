export const TEST_SAMPLE_RATE = 8_000;

/** Smoothed noise: broadband enough for one clear alignment peak. */
export function music(seconds: number, seed: number): Float32Array {
  let state = seed;
  let level = 0;
  return Float32Array.from({ length: seconds * TEST_SAMPLE_RATE }, () => {
    // mulberry32: simpler generators correlate across seeds and match by accident.
    state = (state + 0x6d2b79f5) | 0;
    let bits = Math.imul(state ^ (state >>> 15), 1 | state);
    bits = (bits + Math.imul(bits ^ (bits >>> 7), 61 | bits)) ^ bits;
    const noise = ((bits ^ (bits >>> 14)) >>> 0) / 0x80000000 - 1;
    level = level * 0.95 + noise * 0.05;
    return level;
  });
}
