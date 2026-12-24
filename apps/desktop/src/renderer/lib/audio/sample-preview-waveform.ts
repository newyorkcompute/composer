import { generatePeakLevelFromChannels } from "./waveform-peaks";

/** Columns in the browser preview. Wide enough to read a loop, small enough to decode quickly. */
export const PREVIEW_WAVEFORM_PEAKS = 160;

const peaksByEntryId = new Map<string, Promise<Float32Array>>();
let audioContext: AudioContext | null = null;

export function previewPeaksFromChannels(
  channels: Float32Array[],
  peakCount = PREVIEW_WAVEFORM_PEAKS,
): Float32Array {
  const length = channels.reduce((max, channel) => Math.max(max, channel.length), 0);
  if (length === 0 || peakCount <= 0) return new Float32Array(0);
  const samplesPerPeak = Math.max(1, Math.ceil(length / peakCount));
  return generatePeakLevelFromChannels(channels, samplesPerPeak).peaks;
}

export function paintPreviewWaveform(
  canvas: HTMLCanvasElement,
  width: number,
  height: number,
  peaks: Float32Array | null,
  progress: number,
): void {
  const dpr = window.devicePixelRatio || 1;
  const pixelWidth = Math.max(1, Math.floor(width * dpr));
  const pixelHeight = Math.max(1, Math.floor(height * dpr));
  if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
    canvas.width = pixelWidth;
    canvas.height = pixelHeight;
  }
  const ctx = canvas.getContext("2d");
  if (!ctx || width <= 0 || height <= 0) return;

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);

  const styles = getComputedStyle(canvas);
  const played = styles.getPropertyValue("--color-clip-audio-ink").trim();
  const rest = styles.getPropertyValue("--color-waveform-rest").trim();
  const peakCount = peaks ? peaks.length / 2 : 0;
  if (!peaks || peakCount === 0) {
    ctx.fillStyle = rest;
    ctx.fillRect(0, height / 2, width, 1);
    return;
  }

  let peakAbs = 0;
  for (let index = 0; index < peakCount; index += 1) {
    peakAbs = Math.max(
      peakAbs,
      Math.abs(peaks[index * 2] ?? 0),
      Math.abs(peaks[index * 2 + 1] ?? 0),
    );
  }
  const scale = (height / 2) * 0.86 * (peakAbs > 1e-6 ? 1 / peakAbs : 1);
  const centerY = height / 2;
  const barWidth = width / peakCount;
  const playedUntil = width * Math.min(1, Math.max(0, progress));

  const drawBars = (color: string, fromX: number, toX: number) => {
    ctx.save();
    ctx.beginPath();
    ctx.rect(fromX, 0, Math.max(0, toX - fromX), height);
    ctx.clip();
    ctx.fillStyle = color;
    for (let index = 0; index < peakCount; index += 1) {
      const amplitude = Math.max(
        Math.abs(peaks[index * 2] ?? 0),
        Math.abs(peaks[index * 2 + 1] ?? 0),
      ) * scale;
      const x = index * barWidth;
      ctx.fillRect(
        x,
        centerY - amplitude,
        Math.max(1, barWidth - 0.6),
        Math.max(1, amplitude * 2),
      );
    }
    ctx.restore();
  };

  drawBars(rest, 0, width);
  drawBars(played, 0, playedUntil);
  if (playedUntil > 0 && playedUntil < width) {
    ctx.fillStyle = played;
    ctx.fillRect(playedUntil, 2, 1, height - 4);
  }
}

function previewAudioContext(): AudioContext {
  if (!audioContext || audioContext.state === "closed") {
    audioContext = new AudioContext();
  }
  return audioContext;
}

async function decodePreviewPeaks(data: Uint8Array): Promise<Float32Array> {
  const copy = data.slice().buffer;
  const buffer = await previewAudioContext().decodeAudioData(copy);
  const channels: Float32Array[] = [];
  for (let index = 0; index < buffer.numberOfChannels; index += 1) {
    channels.push(buffer.getChannelData(index));
  }
  return previewPeaksFromChannels(channels);
}

/** Decode a library sample once per id and keep the peaks for the preview strip. */
export function loadPreviewPeaks(entryId: string, data: Uint8Array): Promise<Float32Array> {
  const cached = peaksByEntryId.get(entryId);
  if (cached) return cached;
  const pending = decodePreviewPeaks(data).catch((error: unknown) => {
    peaksByEntryId.delete(entryId);
    throw error;
  });
  peaksByEntryId.set(entryId, pending);
  return pending;
}
