/** Lyria misses a tempo by up to 2 BPM. Further off is more likely another rhythm. */
const MAX_TEMPO_ERROR = 0.04;
/** Drifts by about 5 ms over a minute, which is too little to hear. */
const TEMPO_STEP = 0.0001;
/** Sixteenths, then triplets. */
const GRID_LINES_PER_BEAT = [4, 3];
const MIN_HITS = 16;
/** 1 when every hit is on the grid, about 0 when they fall anywhere. */
const MIN_AGREEMENT = 0.7;
/** Past this share of a grid line, the line on the other side could be the beat. */
const UNCLEAR_OFFSET = 1 / 3;

export interface BeatGrid {
  bpm: number;
  /** Where the first beat falls. Below 0 when it is just before the audio starts. */
  firstBeatSeconds: number;
}

/**
 * The tempo near `expectedBpm` whose grid fits the hits best, or null when they
 * follow none. It is far more exact than an autocorrelation, because it compares
 * hits across the whole recording. The recording has to start on a beat.
 */
export function fitBeatGrid(
  hits: readonly number[],
  expectedBpm: number,
): BeatGrid | null {
  if (hits.length < MIN_HITS) return null;
  let best = { bpm: 0, linesPerBeat: 1, offsetSeconds: 0, agreement: 0 };
  const steps = Math.round(MAX_TEMPO_ERROR / TEMPO_STEP);
  for (const linesPerBeat of GRID_LINES_PER_BEAT) {
    for (let step = -steps; step <= steps; step += 1) {
      const bpm = expectedBpm * (1 + step * TEMPO_STEP);
      const { agreement, offsetSeconds } = compareToGrid(
        hits,
        60 / bpm / linesPerBeat,
      );
      if (agreement > best.agreement) {
        best = { bpm, linesPerBeat, offsetSeconds, agreement };
      }
    }
  }
  if (best.agreement < MIN_AGREEMENT) return null;
  return { bpm: best.bpm, firstBeatSeconds: firstBeat(hits, best) };
}

/** The grid line where the recording starts, or its neighbor if more beats land there. */
function firstBeat(
  hits: readonly number[],
  { bpm, linesPerBeat, offsetSeconds }: {
    bpm: number;
    linesPerBeat: number;
    offsetSeconds: number;
  },
): number {
  const lineSeconds = 60 / bpm / linesPerBeat;
  if (Math.abs(offsetSeconds) < lineSeconds * UNCLEAR_OFFSET) return offsetSeconds;
  const neighbor = offsetSeconds - Math.sign(offsetSeconds) * lineSeconds;
  const hitsOnBeats = (start: number) =>
    hits.filter(
      (hit) => Math.round((hit - start) / lineSeconds) % linesPerBeat === 0,
    ).length;
  return hitsOnBeats(neighbor) > hitsOnBeats(offsetSeconds)
    ? neighbor
    : offsetSeconds;
}

/** Averages the hits as points on a circle that goes around once per grid line. */
function compareToGrid(hits: readonly number[], lineSeconds: number) {
  let x = 0;
  let y = 0;
  for (const hit of hits) {
    const angle = (2 * Math.PI * hit) / lineSeconds;
    x += Math.cos(angle);
    y += Math.sin(angle);
  }
  return {
    agreement: Math.hypot(x, y) / hits.length,
    offsetSeconds: (Math.atan2(y, x) / (2 * Math.PI)) * lineSeconds,
  };
}
