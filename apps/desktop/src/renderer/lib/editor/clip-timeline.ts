import {
  mapFileBeatsToSeconds,
  projectSecondsPerBeat,
} from "@composer/desktop/shared/audio-clip-playback-timing";
import { barBeats, type TimeSignature } from "@composer/song/time-signature";
import { lineForHit, nearestLine, type FileGrid } from "@composer/song/clip-timing";
import { sourceDurationForAudioClip, type AudioClip, type Beat } from "@composer/song";
import { snapBeatsForMode, type SnapMode } from "@composer/song/snap-grid";
import { barAndBeat } from "./zoom";

/** Hits further off than this are worth pointing out. */
const LOOSE_MS = 20;

/** Closer than this, a hit is on the grid. */
const ON_GRID_MS = 1;

/** Used while snapping is off, so that hits can still be told late from early. */
const DEFAULT_GRID_BEATS = 1 / 4;

/** A cut at a hit can land a few samples after it. */
const EDGE_SECONDS = 0.005;

/** Where the seconds of a forward clip's file fall in the song. */
export interface ClipTimeline {
  gridBeats: Beat;
  grid: FileGrid;
  /** The part of the file that the clip plays, once if it loops. */
  range: { start: number; end: number };
  toSeconds: (songBeat: Beat) => number;
  toSongBeat: (seconds: number) => Beat;
  /** Song time that passes in a second of the file, in milliseconds. */
  songMsPerSecond: number;
}

export function clipTimeline(
  clip: AudioClip,
  tempoBpm: number,
  snapMode: SnapMode,
  timeSignature: TimeSignature,
): ClipTimeline {
  const secondsPerBeat = mapFileBeatsToSeconds(1, tempoBpm, clip.alignment);
  const songStart = clip.startBeat - clip.sourceOffsetBeats;
  const toSeconds = (songBeat: Beat) => (songBeat - songStart) * secondsPerBeat;
  // Pulling hits to bar lines would gather whole beats there.
  const gridBeats = Math.min(
    1,
    snapBeatsForMode(snapMode, barBeats(timeSignature)) ?? DEFAULT_GRID_BEATS,
  );
  const start = clip.sourceOffsetBeats * secondsPerBeat;
  return {
    gridBeats,
    grid: { firstLine: toSeconds(0), step: gridBeats * secondsPerBeat },
    range: {
      start: start - EDGE_SECONDS,
      end: start + sourceDurationForAudioClip(clip) * secondsPerBeat - EDGE_SECONDS,
    },
    toSeconds,
    toSongBeat: (seconds) => songStart + seconds / secondsPerBeat,
    songMsPerSecond: (1000 * projectSecondsPerBeat(tempoBpm)) / secondsPerBeat,
  };
}

export interface HitPlace {
  /** The grid line the hit is nearest to, such as "2.2" or "2.2.3" in sixteenths. */
  position: string;
  /** Such as "79 ms late". */
  timing: string;
  isLoose: boolean;
}

/** Where a hit that plays at `seconds` of the file stands against the grid. */
export function hitPlace(
  seconds: number,
  timeline: ClipTimeline,
  timeSignature: TimeSignature,
): HitPlace {
  const position = formatPosition(
    timeline.toSongBeat(nearestLine(seconds, timeline.grid)),
    timeSignature,
  );
  const line = lineForHit(seconds, timeline.grid);
  if (line === null) return { position, timing: "between grid lines", isLoose: false };
  const offMs = (seconds - line) * timeline.songMsPerSecond;
  const distance = Math.abs(offMs);
  if (distance < ON_GRID_MS) return { position, timing: "on the grid", isLoose: false };
  return {
    position,
    timing: `${Math.round(distance)} ms ${offMs > 0 ? "late" : "early"}`,
    isLoose: distance >= LOOSE_MS,
  };
}

export function formatPosition(songBeat: Beat, timeSignature: TimeSignature): string {
  // Grid lines come back from seconds a hair off.
  const sixteenths = Math.floor(songBeat * 4 + 0.01);
  const { bar, beat } = barAndBeat(sixteenths / 4, timeSignature);
  const sixteenthsPerBeat = Math.max(1, 16 / timeSignature.beatUnit);
  const sixteenth = sixteenths % sixteenthsPerBeat;
  return sixteenth === 0 ? `${bar}.${beat}` : `${bar}.${beat}.${sixteenth + 1}`;
}
