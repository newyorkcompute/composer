/**
 * Lyria re-creates the whole track when it edits a section, so audio outside the
 * requested range can change. This keeps the original samples and takes only the
 * edited range, corrected for the constant offset and level shift Lyria adds.
 */

const CROSSFADE_SECONDS = 0.01;
const MAX_LAG_SECONDS = 0.2;
const CONTEXT_SECONDS = 6;
const MIN_CONTEXT_SECONDS = 2;
/** Audio this close to the edit may have been changed by the padded request. */
const CONTEXT_GUARD_SECONDS = 1.5;
const COARSE_STEP = 8;
const MIN_MATCH_CORRELATION = 0.2;
const MAX_LEVEL_CORRECTION = 10 ** (4 / 20);
const MAX_MISSING_SECONDS = 0.25;

export class IncompleteEditError extends Error {
  constructor() {
    super("The edited audio does not cover the selected bars.");
    this.name = "IncompleteEditError";
  }
}

export interface SpliceEditedRangeInput {
  /** Per-channel samples. Both sources must share `sampleRate`. */
  original: readonly Float32Array[];
  edited: readonly Float32Array[];
  sampleRate: number;
  startMs: number;
  endMs: number;
}

type SampleWindow = { start: number; end: number };

export interface EditMatch {
  /** Samples by which the edited track runs late. */
  lag: number;
  /** Gain that brings the edited track to the original's level. */
  gain: number;
}

const UNMATCHED: EditMatch = { lag: 0, gain: 1 };

function mixToMono(channels: readonly Float32Array[]): Float32Array {
  if (channels.length === 1) return channels[0]!;
  const mono = new Float32Array(channels[0]!.length);
  for (const channel of channels) {
    for (let index = 0; index < mono.length; index += 1) {
      mono[index]! += channel[index]! / channels.length;
    }
  }
  return mono;
}

function decimate(samples: Float32Array, step: number): Float32Array {
  const result = new Float32Array(Math.floor(samples.length / step));
  for (let index = 0; index < result.length; index += 1) {
    let sum = 0;
    for (let offset = 0; offset < step; offset += 1) {
      sum += samples[index * step + offset]!;
    }
    result[index] = sum / step;
  }
  return result;
}

/**
 * Audio Lyria was told to leave alone. Empty when there is too little of it: the
 * edited range is different music, so matching against that would shift it.
 */
function matchWindows(
  length: number,
  start: number,
  end: number,
  sampleRate: number,
): SampleWindow[] {
  const guard = CONTEXT_GUARD_SECONDS * sampleRate;
  const span = CONTEXT_SECONDS * sampleRate;
  const context = [
    { start: Math.max(0, start - guard - span), end: start - guard },
    { start: end + guard, end: Math.min(length, end + guard + span) },
  ].filter((window) => window.end > window.start);
  const contextLength = context.reduce(
    (sum, window) => sum + window.end - window.start,
    0,
  );
  return contextLength >= MIN_CONTEXT_SECONDS * sampleRate
    ? context
    : [];
}

function findBestLag(
  original: Float32Array,
  edited: Float32Array,
  windows: readonly SampleWindow[],
  minLag: number,
  maxLag: number,
): EditMatch & { correlation: number } {
  let best = { ...UNMATCHED, correlation: 0 };
  for (let lag = minLag; lag <= maxLag; lag += 1) {
    let cross = 0;
    let originalEnergy = 0;
    let editedEnergy = 0;
    for (const window of windows) {
      const from = Math.max(window.start, -lag);
      const to = Math.min(window.end, original.length, edited.length - lag);
      for (let index = from; index < to; index += 1) {
        const a = original[index]!;
        const b = edited[index + lag]!;
        cross += a * b;
        originalEnergy += a * a;
        editedEnergy += b * b;
      }
    }
    const energy = Math.sqrt(originalEnergy * editedEnergy);
    const correlation = energy > 0 ? cross / energy : 0;
    if (correlation > best.correlation) {
      best = {
        lag,
        gain: Math.sqrt(originalEnergy / editedEnergy),
        correlation,
      };
    }
  }
  return best;
}

export function matchEditToOriginal(input: SpliceEditedRangeInput): EditMatch {
  const { sampleRate } = input;
  const original = mixToMono(input.original);
  const edited = mixToMono(input.edited);
  const windows = matchWindows(
    original.length,
    Math.round((input.startMs / 1000) * sampleRate),
    Math.round((input.endMs / 1000) * sampleRate),
    sampleRate,
  ).map((window) => ({
    start: Math.round(window.start),
    end: Math.round(window.end),
  }));

  const maxCoarseLag = Math.round((MAX_LAG_SECONDS * sampleRate) / COARSE_STEP);
  const coarse = findBestLag(
    decimate(original, COARSE_STEP),
    decimate(edited, COARSE_STEP),
    windows.map((window) => ({
      start: Math.floor(window.start / COARSE_STEP),
      end: Math.floor(window.end / COARSE_STEP),
    })),
    -maxCoarseLag,
    maxCoarseLag,
  );
  if (coarse.correlation < MIN_MATCH_CORRELATION) return UNMATCHED;

  const center = coarse.lag * COARSE_STEP;
  const fine = findBestLag(
    original,
    edited,
    windows,
    center - COARSE_STEP,
    center + COARSE_STEP,
  );
  return {
    lag: fine.lag,
    gain: Math.min(
      MAX_LEVEL_CORRECTION,
      Math.max(1 / MAX_LEVEL_CORRECTION, fine.gain),
    ),
  };
}

/** Returns the original audio with only `startMs`–`endMs` replaced. */
export function spliceEditedRange(
  input: SpliceEditedRangeInput,
): Float32Array[] {
  const { sampleRate } = input;
  const originalLength = input.original[0]?.length ?? 0;
  const editedLength = input.edited[0]?.length ?? 0;
  if (originalLength === 0 || editedLength === 0) {
    throw new IncompleteEditError();
  }

  const { lag, gain } = matchEditToOriginal(input);
  const fade = Math.round(CROSSFADE_SECONDS * sampleRate);
  const requestedStart = Math.round((input.startMs / 1000) * sampleRate);
  const requestedEnd = Math.min(
    originalLength,
    Math.round((input.endMs / 1000) * sampleRate),
  );
  // An early edit has no audio for the very start: fade in once it does.
  const start = lag < 0 ? Math.max(requestedStart, fade - lag) : requestedStart;
  const end = Math.min(requestedEnd, editedLength - lag);
  const missing = requestedEnd - requestedStart - (end - start);
  if (end <= start || missing > MAX_MISSING_SECONDS * sampleRate) {
    throw new IncompleteEditError();
  }

  // Both fades finish on the bar line, so each downbeat comes from one source.
  const fadeInStart = Math.max(0, start - fade);
  const fadeOutStart = end < originalLength ? end - fade : end;
  const editedMono =
    input.original.length === 1 ? mixToMono(input.edited) : null;

  return input.original.map((originalChannel, channelIndex) => {
    const editedChannel =
      editedMono ??
      input.edited[Math.min(channelIndex, input.edited.length - 1)]!;
    const output = originalChannel.slice();
    for (let index = fadeInStart; index < end; index += 1) {
      const mix =
        index < start
          ? (index - fadeInStart) / (start - fadeInStart)
          : index >= fadeOutStart
            ? (end - index) / fade
            : 1;
      output[index] =
        originalChannel[index]! * (1 - mix) +
        editedChannel[index + lag]! * gain * mix;
    }
    return output;
  });
}
