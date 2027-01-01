import { mapClipBeatsToSourceSeconds } from "@composer/desktop/shared/audio-clip-playback-timing";
import type { AudioClip, Beat } from "@composer/song";
import { getPeaksForDisplay, type WaveformPeaks } from "@/lib/audio/waveform-peaks";

/** A stretch of a clip to choose a take for, such as a sung line. */
export interface TakeLine {
  startBeat: Beat;
  endBeat: Beat;
}

/** A take as a clip of its own, with its waveform as it plays. */
export interface TakeSound {
  clip: AudioClip;
  peaks: WaveformPeaks;
}

const WINDOW_SECONDS = 0.02;
/** About 24 dB below the loud parts of a take. */
const QUIET = 0.063;
/** A breath, and not the gap between two words. */
const MIN_PAUSE_SECONDS = 0.15;
const MIN_LINE_BEATS = 2;
/** Nobody sings longer than this without a breath, so it is something else. */
const MAX_LINE_BARS = 4;
/** How much of a bar is enough for a line of its own. */
const MIN_BAR_PART = 1 / 4;

/** How loud a take is in each window of the clip, where 1 is as loud as its loud parts. Null if silent. */
function loudnessOver(
  { clip, peaks }: TakeSound,
  clipStartBeat: Beat,
  windowBeats: Beat,
  windowCount: number,
  tempoBpm: number,
): number[] | null {
  const toSeconds = (beat: Beat) => mapClipBeatsToSourceSeconds(beat, tempoBpm, clip.alignment);
  const startBeat = clip.startBeat - clipStartBeat;
  const start = toSeconds(clip.sourceOffsetBeats);
  const end = toSeconds(clip.sourceOffsetBeats + clip.durationBeats);
  const count = Math.max(1, Math.round(clip.durationBeats / windowBeats));
  const fine = getPeaksForDisplay(peaks, count, start, end);
  // What is past the end of the file has no peaks.
  const secondsInPeaks = Math.min(end, peaks.durationSeconds) - start;
  const windowSeconds = toSeconds(windowBeats);
  const loudness = new Array<number>(windowCount).fill(0);
  const firstWindow = startBeat / windowBeats;
  const windowsPerPeak = secondsInPeaks / windowSeconds / (fine.length / 2);
  for (let index = 0; index < fine.length / 2; index += 1) {
    const window = Math.floor(firstWindow + index * windowsPerPeak);
    if (window < 0 || window >= windowCount) continue;
    const peak = Math.max(Math.abs(fine[index * 2]!), Math.abs(fine[index * 2 + 1]!));
    loudness[window] = Math.max(loudness[window]!, peak);
  }
  const loud = loudness.toSorted((a, b) => a - b)[Math.floor(windowCount * 0.95)]!;
  return loud > 0.001 ? loudness.map((level) => level / loud) : null;
}

function median(values: readonly number[]): number {
  const sorted = values.toSorted((a, b) => a - b);
  const middle = sorted.length / 2;
  return (sorted[Math.ceil(middle) - 1]! + sorted[Math.floor(middle)]!) / 2;
}

/**
 * Pauses of most takes, as the beat in their middle, the longest first. Not of all takes, because
 * one that was sung late fills the pauses of the others.
 */
function sharedPauses(loudness: readonly number[][], windowBeats: Beat, minWindows: number): Beat[] {
  const windowCount = loudness[0]?.length ?? 0;
  const pauses: { middle: Beat; length: number }[] = [];
  let quietFrom: number | null = 0;
  for (let window = 0; window < windowCount; window += 1) {
    const isQuiet = median(loudness.map((levels) => levels[window]!)) < QUIET;
    if (isQuiet) {
      quietFrom ??= window;
      continue;
    }
    // Quiet before the first sound is not between two lines. Nor is quiet after the last.
    if (quietFrom !== null && quietFrom > 0 && window - quietFrom >= minWindows) {
      pauses.push({
        middle: ((quietFrom + window) / 2) * windowBeats,
        length: window - quietFrom,
      });
    }
    quietFrom = null;
  }
  return pauses.sort((a, b) => b.length - a.length).map(({ middle }) => middle);
}

function between(cuts: readonly Beat[], lengthBeats: Beat): TakeLine[] {
  const edges = [0, ...cuts.toSorted((a, b) => a - b), lengthBeats];
  return edges.slice(1).map((endBeat, index) => ({ startBeat: edges[index]!, endBeat }));
}

/**
 * Cuts a clip where its takes pause, which is between the lines of a song. Music without
 * pauses is cut into bars.
 */
export function takeLines(
  clip: { startBeat: Beat; lengthBeats: Beat },
  takes: readonly TakeSound[],
  { tempoBpm, beatsPerBar }: { tempoBpm: number; beatsPerBar: Beat },
): TakeLine[] {
  const windowBeats = (WINDOW_SECONDS * tempoBpm) / 60;
  const windowCount = Math.ceil(clip.lengthBeats / windowBeats);
  const loudness = takes.flatMap((take) => {
    const levels = loudnessOver(take, clip.startBeat, windowBeats, windowCount, tempoBpm);
    return levels ? [levels] : [];
  });
  const pauses = sharedPauses(loudness, windowBeats, MIN_PAUSE_SECONDS / WINDOW_SECONDS);
  const edges = [0, clip.lengthBeats];
  for (const pause of pauses) {
    if (edges.every((edge) => Math.abs(edge - pause) >= MIN_LINE_BEATS)) edges.push(pause);
  }
  const cuts = edges.slice(2);
  const maxLineBeats = (cuts.length > 0 ? MAX_LINE_BARS : 1) * beatsPerBar;
  return between(cuts, clip.lengthBeats).flatMap((line) =>
    line.endBeat - line.startBeat > maxLineBeats
      ? barsOf(line, clip.startBeat, beatsPerBar)
      : [line],
  );
}

/** Cuts a stretch at the song's bar lines, but not right next to its ends. */
function barsOf({ startBeat, endBeat }: TakeLine, clipStartBeat: Beat, beatsPerBar: Beat): TakeLine[] {
  const firstBar = Math.ceil((clipStartBeat + startBeat) / beatsPerBar + MIN_BAR_PART);
  const count = Math.max(0, Math.ceil((clipStartBeat + endBeat) / beatsPerBar - MIN_BAR_PART) - firstBar);
  const bars = Array.from(
    { length: count },
    (_, index) => (firstBar + index) * beatsPerBar - clipStartBeat - startBeat,
  );
  return between(bars, endBeat - startBeat).map((bar) => ({
    startBeat: bar.startBeat + startBeat,
    endBeat: bar.endBeat + startBeat,
  }));
}
