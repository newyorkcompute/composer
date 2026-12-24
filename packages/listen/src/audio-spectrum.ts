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
  startFrame = 0,
): Promise<void> {
  if (startFrame >= frameCount) return;
  assertNotAborted(options?.shouldAbort);
  if (
    startFrame > 0 &&
    startFrame % DSP_YIELD_EVERY_FRAMES === 0 &&
    options?.scheduleYield
  ) {
    await options.scheduleYield();
  }
  processFrame(startFrame);
  return processFramesWithYield(
    frameCount,
    options,
    processFrame,
    frameStep,
    startFrame + frameStep,
  );
}

function applyHannWindow(frame: Float32Array): Float32Array {
  const windowed = new Float32Array(frame.length);
  const denom = Math.max(1, frame.length - 1);
  for (let i = 0; i < frame.length; i += 1) {
    const w = 0.5 * (1 - Math.cos((2 * Math.PI * i) / denom));
    windowed[i] = (frame[i] ?? 0) * w;
  }
  return windowed;
}

function nextPowerOfTwo(value: number): number {
  let power = 1;
  while (power < value) power <<= 1;
  return power;
}

function fftRadix2(real: Float32Array, imag: Float32Array): void {
  const n = real.length;
  if (n <= 1) return;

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
    const angle = (-2 * Math.PI) / size;
    const wStepReal = Math.cos(angle);
    const wStepImag = Math.sin(angle);
    for (let i = 0; i < n; i += size) {
      let wReal = 1;
      let wImag = 0;
      for (let k = 0; k < halfSize; k += 1) {
        const evenIndex = i + k;
        const oddIndex = i + k + halfSize;
        const oddReal = real[oddIndex]!;
        const oddImag = imag[oddIndex]!;
        const tReal = wReal * oddReal - wImag * oddImag;
        const tImag = wReal * oddImag + wImag * oddReal;
        real[oddIndex] = real[evenIndex]! - tReal;
        imag[oddIndex] = imag[evenIndex]! - tImag;
        real[evenIndex] = real[evenIndex]! + tReal;
        imag[evenIndex] = imag[evenIndex]! + tImag;
        const nextWReal = wReal * wStepReal - wImag * wStepImag;
        wImag = wReal * wStepImag + wImag * wStepReal;
        wReal = nextWReal;
      }
    }
  }
}

export function computeMagnitudeSpectrum(frame: Float32Array, applyWindow = true): Float32Array {
  const input = applyWindow ? applyHannWindow(frame) : frame;
  const fftSize = nextPowerOfTwo(input.length);
  const real = new Float32Array(fftSize);
  const imag = new Float32Array(fftSize);
  for (let i = 0; i < input.length; i += 1) {
    real[i] = input[i] ?? 0;
  }
  fftRadix2(real, imag);
  const magnitudes = new Float32Array(fftSize / 2);
  for (let i = 0; i < magnitudes.length; i += 1) {
    magnitudes[i] = Math.hypot(real[i] ?? 0, imag[i] ?? 0);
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
