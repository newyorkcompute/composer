/** Pure canvas drawing helpers for min/max waveform peaks. */

export const PEAK_FILL_RATIO = 0.9;

/** Dense enough that per-peak `fillRect` is slower than a single filled path. */
const DENSE_PEAK_THRESHOLD = 1.5;

export function computePeakNormalization(peaks: Float32Array): number {
  const peakCount = peaks.length / 2;
  let peakAbs = 0;
  for (let peakIndex = 0; peakIndex < peakCount; peakIndex += 1) {
    const min = peaks[peakIndex * 2] ?? 0;
    const max = peaks[peakIndex * 2 + 1] ?? 0;
    peakAbs = Math.max(peakAbs, Math.abs(min), Math.abs(max));
  }
  return peakAbs > 1e-6 ? 1 / peakAbs : 1;
}

function peakAmplitude(min: number, max: number): number {
  return Math.max(Math.abs(min), Math.abs(max));
}

function drawWaveformPath(
  ctx: CanvasRenderingContext2D,
  peaks: Float32Array,
  peakCount: number,
  centerY: number,
  amplitudeScale: number,
  waveformLeft: number,
  waveformWidth: number,
): void {
  if (peakCount === 1) {
    const min = peaks[0] ?? 0;
    const max = peaks[1] ?? 0;
    const amplitude = peakAmplitude(min, max);
    const x = waveformLeft;
    const top = centerY - amplitude * amplitudeScale;
    const bottom = centerY + amplitude * amplitudeScale;
    ctx.fillRect(x, top, Math.max(1, waveformWidth), Math.max(1.5, bottom - top));
    return;
  }

  ctx.beginPath();
  const firstAmplitude = peakAmplitude(peaks[0] ?? 0, peaks[1] ?? 0);
  ctx.moveTo(waveformLeft, centerY - firstAmplitude * amplitudeScale);

  for (let peakIndex = 1; peakIndex < peakCount; peakIndex += 1) {
    const amplitude = peakAmplitude(
      peaks[peakIndex * 2] ?? 0,
      peaks[peakIndex * 2 + 1] ?? 0,
    );
    const x = waveformLeft + (peakIndex / peakCount) * waveformWidth;
    ctx.lineTo(x, centerY - amplitude * amplitudeScale);
  }

  const lastAmplitude = peakAmplitude(
    peaks[(peakCount - 1) * 2] ?? 0,
    peaks[(peakCount - 1) * 2 + 1] ?? 0,
  );
  const lastX = waveformLeft + ((peakCount - 1) / peakCount) * waveformWidth;
  ctx.lineTo(lastX, centerY + lastAmplitude * amplitudeScale);

  for (let peakIndex = peakCount - 2; peakIndex >= 0; peakIndex -= 1) {
    const amplitude = peakAmplitude(
      peaks[peakIndex * 2] ?? 0,
      peaks[peakIndex * 2 + 1] ?? 0,
    );
    const x = waveformLeft + (peakIndex / peakCount) * waveformWidth;
    ctx.lineTo(x, centerY + amplitude * amplitudeScale);
  }

  ctx.closePath();
  ctx.fill();
}

function drawWaveformBars(
  ctx: CanvasRenderingContext2D,
  peaks: Float32Array,
  peakCount: number,
  centerY: number,
  amplitudeScale: number,
  waveformLeft: number,
  waveformWidth: number,
  waveformRight: number,
): void {
  const barWidth = Math.max(1, waveformWidth / peakCount);

  for (let peakIndex = 0; peakIndex < peakCount; peakIndex += 1) {
    const min = peaks[peakIndex * 2] ?? 0;
    const max = peaks[peakIndex * 2 + 1] ?? 0;
    const amplitude = peakAmplitude(min, max);
    const x = waveformLeft + (peakIndex / peakCount) * waveformWidth;
    const top = centerY - amplitude * amplitudeScale;
    const bottom = centerY + amplitude * amplitudeScale;
    const visibleBarWidth = Math.max(0, Math.min(barWidth, waveformRight - x));
    ctx.fillRect(x, top, visibleBarWidth, Math.max(1.5, bottom - top));
  }
}

function drawFadeOverlays(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  fadeInBeats: number,
  fadeOutBeats: number,
  durationBeats: number,
  clipWidth: number,
  visibleLeft: number,
): void {
  if (durationBeats <= 0 || clipWidth <= 0) return;

  const fadeInWidth = (fadeInBeats / durationBeats) * clipWidth;
  const fadeOutWidth = (fadeOutBeats / durationBeats) * clipWidth;
  const fadeInStart = -visibleLeft;
  const fadeOutStart = clipWidth - fadeOutWidth - visibleLeft;

  if (fadeInWidth > 0 && fadeInStart < width) {
    const gradient = ctx.createLinearGradient(fadeInStart, 0, fadeInStart + fadeInWidth, 0);
    gradient.addColorStop(0, "rgb(0 0 0 / 35%)");
    gradient.addColorStop(1, "rgb(0 0 0 / 0%)");
    ctx.fillStyle = gradient;
    ctx.fillRect(Math.max(0, fadeInStart), 0, fadeInWidth, height);
  }

  if (fadeOutWidth > 0 && fadeOutStart < width) {
    const gradient = ctx.createLinearGradient(fadeOutStart, 0, fadeOutStart + fadeOutWidth, 0);
    gradient.addColorStop(0, "rgb(0 0 0 / 0%)");
    gradient.addColorStop(1, "rgb(0 0 0 / 35%)");
    ctx.fillStyle = gradient;
    ctx.fillRect(Math.max(0, fadeOutStart), 0, fadeOutWidth, height);
  }
}

export interface LoopedWaveformSegment {
  peaks: Float32Array;
  waveformLeft: number;
  waveformWidth: number;
  isRepeat: boolean;
}

function drawWaveformPeaksSegment(
  ctx: CanvasRenderingContext2D,
  peaks: Float32Array,
  centerY: number,
  height: number,
  amplitudeScale: number,
  waveformLeft: number,
  waveformWidth: number,
  opacity: number,
): void {
  const peakCount = peaks.length / 2;
  if (peakCount === 0 || waveformWidth <= 0) return;

  const waveformRight = waveformLeft + waveformWidth;
  ctx.save();
  ctx.globalAlpha = opacity;
  ctx.beginPath();
  ctx.rect(waveformLeft, 0, waveformWidth, height);
  ctx.clip();

  const isDense = peakCount > waveformWidth * DENSE_PEAK_THRESHOLD;
  if (isDense) {
    drawWaveformPath(
      ctx,
      peaks,
      peakCount,
      centerY,
      amplitudeScale,
      waveformLeft,
      waveformWidth,
    );
  } else {
    drawWaveformBars(
      ctx,
      peaks,
      peakCount,
      centerY,
      amplitudeScale,
      waveformLeft,
      waveformWidth,
      waveformRight,
    );
  }

  ctx.restore();
}

/** Draws the peaks in the context's current fill color. */
export function drawWaveform(
  ctx: CanvasRenderingContext2D,
  peaks: Float32Array,
  width: number,
  height: number,
  fadeInBeats: number,
  fadeOutBeats: number,
  durationBeats: number,
  waveformLeft: number,
  waveformWidth: number,
  clipWidth: number,
  visibleLeft: number,
): void {
  const centerY = height / 2;
  const halfHeight = (height / 2) * PEAK_FILL_RATIO;
  const peakCount = peaks.length / 2;

  ctx.clearRect(0, 0, width, height);
  if (peakCount === 0 || waveformWidth <= 0) return;

  const normalize = computePeakNormalization(peaks);
  const amplitudeScale = halfHeight * normalize;

  drawWaveformPeaksSegment(
    ctx,
    peaks,
    centerY,
    height,
    amplitudeScale,
    waveformLeft,
    waveformWidth,
    0.88,
  );
  drawFadeOverlays(
    ctx,
    width,
    height,
    fadeInBeats,
    fadeOutBeats,
    durationBeats,
    clipWidth,
    visibleLeft,
  );
}

/** Draws the peaks in the context's current fill color, with repeats fainter. */
export function drawLoopedWaveform(
  ctx: CanvasRenderingContext2D,
  segments: readonly LoopedWaveformSegment[],
  width: number,
  height: number,
  fadeInBeats: number,
  fadeOutBeats: number,
  durationBeats: number,
  clipWidth: number,
  visibleLeft: number,
): void {
  const centerY = height / 2;
  const halfHeight = (height / 2) * PEAK_FILL_RATIO;

  ctx.clearRect(0, 0, width, height);
  if (segments.length === 0) return;

  let peakAbs = 0;
  for (const segment of segments) {
    const peakCount = segment.peaks.length / 2;
    for (let peakIndex = 0; peakIndex < peakCount; peakIndex += 1) {
      const min = segment.peaks[peakIndex * 2] ?? 0;
      const max = segment.peaks[peakIndex * 2 + 1] ?? 0;
      peakAbs = Math.max(peakAbs, Math.abs(min), Math.abs(max));
    }
  }
  const normalize = peakAbs > 1e-6 ? 1 / peakAbs : 1;
  const amplitudeScale = halfHeight * normalize;

  for (const segment of segments) {
    drawWaveformPeaksSegment(
      ctx,
      segment.peaks,
      centerY,
      height,
      amplitudeScale,
      segment.waveformLeft,
      segment.waveformWidth,
      segment.isRepeat ? 0.54 : 0.88,
    );
  }

  drawFadeOverlays(
    ctx,
    width,
    height,
    fadeInBeats,
    fadeOutBeats,
    durationBeats,
    clipWidth,
    visibleLeft,
  );
}
