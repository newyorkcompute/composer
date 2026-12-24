import {
  MAX_TIMED_HITS,
  type ClipTiming,
  type TimedHit,
} from "@composer/desktop/shared/clip-timing";

/** Hits closer than this would leave no room for the sound of the first. */
export const MIN_HIT_GAP_SECONDS = 0.03;

/** A hit further than this from a grid line, in grid steps, belongs to no line. */
const GRID_REACH = 0.35;

/** Smaller moves cannot be heard. */
const UNMOVED_SECONDS = 1e-4;

/** Grid lines of the song, in seconds of a clip's file. */
export interface FileGrid {
  firstLine: number;
  step: number;
}

export function isRetimed(timing: ClipTiming | undefined): timing is ClipTiming {
  return timing?.hits.some(isMoved) ?? false;
}

const timingKeys = new WeakMap<ClipTiming, string>();

/** Equal for recordings that sound the same. Playback asks often, and hits can be many. */
export function clipTimingKey(timing: ClipTiming | undefined): string {
  if (!isRetimed(timing)) return "";
  const key =
    timingKeys.get(timing) ?? timing.hits.map(({ at, to }) => `${at}>${to}`).join();
  timingKeys.set(timing, key);
  return key;
}

export function isMoved({ at, to }: TimedHit): boolean {
  return Math.abs(to - at) > UNMOVED_SECONDS;
}

export function nearestLine(seconds: number, { firstLine, step }: FileGrid): number {
  return firstLine + Math.round((seconds - firstLine) / step) * step;
}

/** The grid line a hit was meant for, or null when it lies between two. */
export function lineForHit(seconds: number, grid: FileGrid): number | null {
  const line = nearestLine(seconds, grid);
  return line >= 0 && Math.abs(line - seconds) <= GRID_REACH * grid.step ? line : null;
}

/** A recording's hits where they were played, for a clip that has moved none. */
export function untouchedTiming(
  found: readonly number[],
  fileSeconds: number,
): ClipTiming {
  const isInside = (at: number) =>
    at >= MIN_HIT_GAP_SECONDS && at <= fileSeconds - MIN_HIT_GAP_SECONDS;
  return {
    fileSeconds,
    tightened: 0,
    hits: found
      .filter(isInside)
      .slice(0, MAX_TIMED_HITS)
      .map((at) => ({ at, to: at })),
  };
}

/** Mark a moment of the file without moving any sound, unless a hit is there already. */
export function addHit(timing: ClipTiming, at: number): ClipTiming {
  const { hits, fileSeconds } = timing;
  const hit = { at, to: playedAt(at, timing) };
  const edges = [{ at: 0, to: 0 }, ...hits, { at: fileSeconds, to: fileSeconds }];
  const hasRoom = edges.every(
    (other) =>
      Math.abs(other.at - hit.at) >= MIN_HIT_GAP_SECONDS &&
      Math.abs(other.to - hit.to) >= MIN_HIT_GAP_SECONDS,
  );
  if (!hasRoom || hits.length >= MAX_TIMED_HITS) return timing;
  const next = hits.findIndex((other) => other.at > at);
  return { ...timing, hits: hits.toSpliced(next < 0 ? hits.length : next, 0, hit) };
}

/** Forget a hit. The sound around it then moves with the hits beside it. */
export function removeHit(timing: ClipTiming, index: number): ClipTiming {
  return { ...timing, hits: timing.hits.toSpliced(index, 1) };
}

/** Where a moment of the file plays once its hits have moved. */
export function playedAt(seconds: number, timing: ClipTiming): number {
  return interpolate(seconds, timing, "at", "to");
}

/** The moment of the file that plays at `seconds`. */
export function recordedAt(seconds: number, timing: ClipTiming): number {
  return interpolate(seconds, timing, "to", "at");
}

function interpolate(
  seconds: number,
  { hits, fileSeconds }: ClipTiming,
  from: "at" | "to",
  onto: "at" | "to",
): number {
  let low = 0;
  let high = hits.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (hits[middle]![from] <= seconds) low = middle + 1;
    else high = middle;
  }
  const before = hits[low - 1] ?? { at: 0, to: 0 };
  const after = hits[low] ?? { at: fileSeconds, to: fileSeconds };
  const share = (seconds - before[from]) / (after[from] - before[from]);
  return before[onto] + share * (after[onto] - before[onto]);
}

/** Put one hit somewhere else. It cannot pass the hits beside it, which stay put. */
export function moveHit(timing: ClipTiming, index: number, seconds: number): ClipTiming {
  return withHit(timing, index, { byHand: true, to: seconds });
}

/** Put one hit back where it was played. */
export function resetHit(timing: ClipTiming, index: number): ClipTiming {
  return withHit(timing, index, { to: timing.hits[index]!.at });
}

function withHit(
  timing: ClipTiming,
  index: number,
  { to, ...placed }: Omit<TimedHit, "at">,
): ClipTiming {
  const { hits, fileSeconds } = timing;
  const earliest = (hits[index - 1]?.to ?? 0) + MIN_HIT_GAP_SECONDS;
  const latest = (hits[index + 1]?.to ?? fileSeconds) - MIN_HIT_GAP_SECONDS;
  return {
    ...timing,
    hits: hits.with(index, {
      at: hits[index]!.at,
      to: Math.max(earliest, Math.min(latest, to)),
      ...placed,
    }),
  };
}

/**
 * Pull the hits in `range` toward the grid, leaving the ones placed by hand. Where
 * several hits are near one line, only the nearest goes there and the rest follow.
 */
export function tightenHits(
  timing: ClipTiming,
  strength: number,
  grid: FileGrid,
  range: { start: number; end: number },
): ClipTiming {
  const { hits, fileSeconds } = timing;
  const isFree = ({ at, byHand }: TimedHit) =>
    !byHand && at >= range.start && at < range.end;
  const nearest = new Map<number, TimedHit>();
  for (const hit of hits.filter(isFree)) {
    const line = lineForHit(hit.at, grid);
    if (line === null) continue;
    const rival = nearest.get(line);
    if (!rival || Math.abs(hit.at - line) < Math.abs(rival.at - line)) {
      nearest.set(line, hit);
    }
  }
  const pulled = new Map(
    Array.from(nearest, ([line, hit]) => [hit, hit.at + (line - hit.at) * strength]),
  );
  const pulledOnly: ClipTiming = {
    ...timing,
    hits: Array.from(pulled, ([{ at }, to]) => ({ at, to })),
  };
  const places = hits.map((hit) =>
    isFree(hit) ? (pulled.get(hit) ?? playedAt(hit.at, pulledOnly)) : hit.to,
  );
  let earliest = MIN_HIT_GAP_SECONDS;
  hits.forEach((hit, index) => {
    if (isFree(hit)) places[index] = Math.max(earliest, places[index]!);
    earliest = places[index]! + MIN_HIT_GAP_SECONDS;
  });
  let latest = fileSeconds - MIN_HIT_GAP_SECONDS;
  hits.toReversed().forEach((hit, fromEnd) => {
    const index = hits.length - 1 - fromEnd;
    if (isFree(hit)) places[index] = Math.min(latest, places[index]!);
    latest = places[index]! - MIN_HIT_GAP_SECONDS;
  });
  return {
    ...timing,
    tightened: strength,
    hits: hits.map((hit, index) => ({ ...hit, to: places[index]! })),
  };
}
