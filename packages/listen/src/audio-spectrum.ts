const DSP_YIELD_EVERY_FRAMES = 32;

export type FrameLoopOptions = {
  shouldAbort?: () => boolean;
  scheduleYield?: () => Promise<void>;
};

export function assertNotAborted(shouldAbort?: () => boolean): void {
  if (shouldAbort?.()) {
    throw new Error("Audio analysis aborted");
  }
}

export async function processFramesWithYield(
  frameCount: number,
  options: FrameLoopOptions | undefined,
  processFrame: (frame: number) => void,
  frameStep = 1,
): Promise<void> {
  for (let frame = 0; frame < frameCount; frame += frameStep) {
    assertNotAborted(options?.shouldAbort);
    if (frame > 0 && frame % DSP_YIELD_EVERY_FRAMES === 0 && options?.scheduleYield) {
      // react-doctor-disable-next-line react-doctor/async-await-in-loop -- pauses so the page stays responsive
      await options.scheduleYield();
    }
    processFrame(frame);
  }
}

/** By length. Every caller uses the same few. */
const hannWindows = new Map<number, Float64Array>();

function hannWindow(length: number): Float64Array {
  const known = hannWindows.get(length);
  if (known) return known;
  const denom = Math.max(1, length - 1);
  const weights = Float64Array.from(
    { length },
    (_, i) => 0.5 * (1 - Math.cos((2 * Math.PI * i) / denom)),
  );
  hannWindows.set(length, weights);
  return weights;
}

function applyHannWindow(frame: Float32Array): Float32Array {
  const weights = hannWindow(frame.length);
  return frame.map((sample, i) => sample * weights[i]!);
}

function nextPowerOfTwo(value: number): number {
  let power = 1;
  while (power < value) power <<= 1;
  return power;
}

/** The cosines and sines of the first half turn, by length. Every caller uses the same few. */
const halfTurns = new Map<number, { cosines: Float64Array; sines: Float64Array }>();

function halfTurn(length: number) {
  const known = halfTurns.get(length);
  if (known) return known;
  const angles = Float64Array.from({ length: length / 2 }, (_, i) => (-2 * Math.PI * i) / length);
  const turn = { cosines: angles.map(Math.cos), sines: angles.map(Math.sin) };
  halfTurns.set(length, turn);
  return turn;
}

function fftRadix2(real: Float32Array, imag: Float32Array): void {
  const n = real.length;
  if (n <= 1) return;
  const { cosines, sines } = halfTurn(n);

  let j = 0;
  for (let i = 1; i < n; i += 1) {
    let bit = n >> 1;
    while (j & bit) {
      j ^= bit;
      bit >>= 1;
    }
    j ^= bit;
    if (i < j) {
      const tempReal = real[i]!;
      real[i] = real[j]!;
      real[j] = tempReal;
      const tempImag = imag[i]!;
      imag[i] = imag[j]!;
      imag[j] = tempImag;
    }
  }

  for (let size = 2; size <= n; size <<= 1) {
    const halfSize = size >> 1;
    const turnStep = n / size;
    for (let i = 0; i < n; i += size) {
      for (let k = 0; k < halfSize; k += 1) {
        const evenIndex = i + k;
        const oddIndex = evenIndex + halfSize;
        const wReal = cosines[k * turnStep]!;
        const wImag = sines[k * turnStep]!;
        const oddReal = real[oddIndex]!;
        const oddImag = imag[oddIndex]!;
        const evenReal = real[evenIndex]!;
        const evenImag = imag[evenIndex]!;
        const tReal = wReal * oddReal - wImag * oddImag;
        const tImag = wReal * oddImag + wImag * oddReal;
        real[oddIndex] = evenReal - tReal;
        imag[oddIndex] = evenImag - tImag;
        real[evenIndex] = evenReal + tReal;
        imag[evenIndex] = evenImag + tImag;
      }
    }
  }
}

export function computeMagnitudeSpectrum(frame: Float32Array, applyWindow = true): Float32Array {
  const input = applyWindow ? applyHannWindow(frame) : frame;
  const fftSize = Math.max(2, nextPowerOfTwo(input.length));
  // Real sound needs only half the work: every second sample goes in as an imaginary part.
  const half = fftSize / 2;
  const real = new Float32Array(half);
  const imag = new Float32Array(half);
  for (let i = 0; i < input.length; i += 2) {
    real[i >> 1] = input[i]!;
    imag[i >> 1] = input[i + 1] ?? 0;
  }
  fftRadix2(real, imag);
  const { cosines, sines } = halfTurn(fftSize);
  const magnitudes = new Float32Array(half);
  for (let bin = 0; bin < half; bin += 1) {
    const mirror = (half - bin) % half;
    const evenReal = real[bin]! + real[mirror]!;
    const evenImag = imag[bin]! - imag[mirror]!;
    const oddReal = imag[bin]! + imag[mirror]!;
    const oddImag = real[mirror]! - real[bin]!;
    const binReal = evenReal + cosines[bin]! * oddReal - sines[bin]! * oddImag;
    const binImag = evenImag + cosines[bin]! * oddImag + sines[bin]! * oddReal;
    // Math.hypot takes many times as long, to avoid overflows that audio can't cause.
    magnitudes[bin] = Math.sqrt(binReal * binReal + binImag * binImag) / 2;
  }
  return magnitudes;
}

/**
 * Calls back with each peak of a spectrum and its frequency, placed between bins
 * by a parabola through the log magnitudes.
 */
export function forEachSpectralPeak(
  magnitudes: Float32Array,
  { hzPerBin, minHz, maxHz }: { hzPerBin: number; minHz: number; maxHz: number },
  visit: (frequency: number, magnitude: number) => void,
): void {
  const firstBin = Math.max(1, Math.ceil(minHz / hzPerBin));
  const lastBin = Math.min(magnitudes.length - 2, Math.floor(maxHz / hzPerBin));
  for (let bin = firstBin; bin <= lastBin; bin += 1) {
    const magnitude = magnitudes[bin]!;
    const below = magnitudes[bin - 1]!;
    const above = magnitudes[bin + 1]!;
    if (magnitude <= below || magnitude < above) continue;
    visit((bin + peakOffset(below, magnitude, above)) * hzPerBin, magnitude);
  }
}

/** Where a peak really sits between bins. */
function peakOffset(below: number, peak: number, above: number): number {
  const floor = peak * 1e-6;
  const left = Math.log(Math.max(below, floor));
  const center = Math.log(peak);
  const right = Math.log(Math.max(above, floor));
  return (left - right) / (2 * (left - 2 * center + right));
}
