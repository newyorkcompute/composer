/**
 * The spectrogram that HTDemucs was trained on, and the way back to audio. Matches `_spec` and
 * `_ispec` in https://github.com/adefossez/demucs/blob/main/demucs/htdemucs.py.
 */

/** Samples that the model takes at a time, 7.8 seconds at 44.1 kHz. */
export const SEGMENT_SAMPLES = 343_980;
export const SPECTRUM_FRAMES = 336;
export const SPECTRUM_BINS = 2_048;

const FFT_SIZE = 4_096;
const HOP = 1_024;
const PADDING = (HOP / 2) * 3;
const SCALE = 1 / Math.sqrt(FFT_SIZE);
/** What the squared windows of the four frames over any sample add up to. */
const WINDOW_OVERLAP = 1.5;

const hann = Float32Array.from(
  { length: FFT_SIZE },
  (_, index) => 0.5 - 0.5 * Math.cos((2 * Math.PI * index) / FFT_SIZE),
);
const cosines = Float64Array.from({ length: FFT_SIZE / 2 }, (_, index) =>
  Math.cos((2 * Math.PI * index) / FFT_SIZE),
);
const sines = Float64Array.from({ length: FFT_SIZE / 2 }, (_, index) =>
  Math.sin((2 * Math.PI * index) / FFT_SIZE),
);
const reversed = Uint16Array.from({ length: FFT_SIZE }, (_, index) => {
  let result = 0;
  for (let bit = 1; bit < FFT_SIZE; bit *= 2) result = result * 2 + (index & bit ? 1 : 0);
  return result;
});

/** An FFT in place. Swap the two arrays for the inverse. */
function transform(real: Float64Array, imaginary: Float64Array): void {
  for (let index = 0; index < FFT_SIZE; index += 1) {
    const other = reversed[index]!;
    if (other <= index) continue;
    [real[index], real[other]] = [real[other]!, real[index]!];
    [imaginary[index], imaginary[other]] = [imaginary[other]!, imaginary[index]!];
  }
  for (let half = 1; half < FFT_SIZE; half *= 2) {
    const step = FFT_SIZE / (half * 2);
    for (let start = 0; start < FFT_SIZE; start += half * 2) {
      for (let offset = 0; offset < half; offset += 1) {
        const cosine = cosines[offset * step]!;
        const sine = sines[offset * step]!;
        const low = start + offset;
        const high = low + half;
        const turnedReal = real[high]! * cosine + imaginary[high]! * sine;
        const turnedImaginary = imaginary[high]! * cosine - real[high]! * sine;
        real[high] = real[low]! - turnedReal;
        imaginary[high] = imaginary[low]! - turnedImaginary;
        real[low] = real[low]! + turnedReal;
        imaginary[low] = imaginary[low]! + turnedImaginary;
      }
    }
  }
}

/** The sample at an index that may lie outside the segment, where the audio is mirrored. */
function mirrored(index: number): number {
  if (index < 0) return -index;
  return index < SEGMENT_SAMPLES ? index : 2 * (SEGMENT_SAMPLES - 1) - index;
}

/** Two channels in, and out as [left real, left imaginary, right real, right imaginary]. */
export function toSpectrum(left: Float32Array, right: Float32Array): Float32Array {
  const size = SPECTRUM_BINS * SPECTRUM_FRAMES;
  const spectrum = new Float32Array(4 * size);
  const real = new Float64Array(FFT_SIZE);
  const imaginary = new Float64Array(FFT_SIZE);
  for (let frame = 0; frame < SPECTRUM_FRAMES; frame += 1) {
    // Both channels go through one FFT, as the real and the imaginary part of its input.
    for (let index = 0; index < FFT_SIZE; index += 1) {
      const source = mirrored(frame * HOP - PADDING + index);
      real[index] = left[source]! * hann[index]!;
      imaginary[index] = right[source]! * hann[index]!;
    }
    transform(real, imaginary);
    for (let bin = 0; bin < SPECTRUM_BINS; bin += 1) {
      const mirror = (FFT_SIZE - bin) % FFT_SIZE;
      const target = bin * SPECTRUM_FRAMES + frame;
      const half = SCALE / 2;
      spectrum[target] = (real[bin]! + real[mirror]!) * half;
      spectrum[size + target] = (imaginary[bin]! - imaginary[mirror]!) * half;
      spectrum[2 * size + target] = (imaginary[bin]! + imaginary[mirror]!) * half;
      spectrum[3 * size + target] = (real[mirror]! - real[bin]!) * half;
    }
  }
  return spectrum;
}

/** Adds the audio of a spectrum, laid out as `toSpectrum` returns it, to two channels. */
export function addFromSpectrum(
  spectrum: Float32Array,
  left: Float32Array,
  right: Float32Array,
): void {
  const size = SPECTRUM_BINS * SPECTRUM_FRAMES;
  const real = new Float64Array(FFT_SIZE);
  const imaginary = new Float64Array(FFT_SIZE);
  for (let frame = 0; frame < SPECTRUM_FRAMES; frame += 1) {
    real[SPECTRUM_BINS] = 0;
    imaginary[SPECTRUM_BINS] = 0;
    for (let bin = 0; bin < SPECTRUM_BINS; bin += 1) {
      const source = bin * SPECTRUM_FRAMES + frame;
      const mirror = (FFT_SIZE - bin) % FFT_SIZE;
      const leftReal = spectrum[source]!;
      const leftImaginary = bin === 0 ? 0 : spectrum[size + source]!;
      const rightReal = spectrum[2 * size + source]!;
      const rightImaginary = bin === 0 ? 0 : spectrum[3 * size + source]!;
      real[mirror] = leftReal + rightImaginary;
      imaginary[mirror] = rightReal - leftImaginary;
      real[bin] = leftReal - rightImaginary;
      imaginary[bin] = rightReal + leftImaginary;
    }
    transform(imaginary, real);
    const start = frame * HOP - PADDING;
    const end = Math.min(FFT_SIZE, SEGMENT_SAMPLES - start);
    for (let index = Math.max(0, -start); index < end; index += 1) {
      const gain = (hann[index]! * SCALE) / WINDOW_OVERLAP;
      left[start + index] = left[start + index]! + real[index]! * gain;
      right[start + index] = right[start + index]! + imaginary[index]! * gain;
    }
  }
}
