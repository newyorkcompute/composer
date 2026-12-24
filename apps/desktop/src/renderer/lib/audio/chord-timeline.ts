import type { AudioAnalysisResult, ChordSpan } from "@composer/desktop/shared/audio-analysis-schema";
import type { AudioClip } from "@composer/song";
import {
  audioAnalysisClipContext,
  playedSourceBeats,
  sourceMsPerBeat,
  type AudioAnalysisTimelineContext,
} from "./audio-analysis-range";

export interface ChordChange {
  /** Counted from 1 at the start of the bar, in quarter notes. */
  beat: number;
  /** Null where no chord is clear. */
  chord: { name: string; confidence: number } | null;
}

export interface BarChords {
  /** As the user counts bars, from 1. */
  bar: number;
  /** What sounds at the start of the bar, then each change. */
  changes: ChordChange[];
}

/**
 * The chords of a clip as it plays in the song, bar by bar. Without a bar range, a
 * looping clip is followed once through its loop.
 */
export function chordsByBar(
  result: AudioAnalysisResult,
  clip: AudioClip,
  { tempoBpm, beatsPerBar, barRange }: AudioAnalysisTimelineContext,
): BarChords[] {
  if (result.chords.kind !== "estimated") return [];
  const { spans } = result.chords;
  const context = audioAnalysisClipContext(clip);
  const passBeats = playedSourceBeats(context);
  const secondsPerBeat = sourceMsPerBeat(context, tempoBpm) / 1000;
  const startBeat = barRange ? barRange.startBar * beatsPerBar : clip.startBeat;
  const endBeat = barRange ? barRange.endBar * beatsPerBar : clip.startBeat + passBeats;
  const { startSeconds } = result.sourceRange;
  const analyzedUntil = startSeconds + result.analyzedCoverage.analyzedDurationSeconds;

  const soundingAt = (beat: number): ChordChange["chord"] | undefined => {
    if (beat < startBeat || beat >= endBeat) return undefined;
    const beatsIntoPass = (beat - clip.startBeat) % passBeats;
    const sourceBeats =
      context.sourceOffsetBeats +
      (context.isReversed ? passBeats - beatsIntoPass : beatsIntoPass);
    const seconds = sourceBeats * secondsPerBeat;
    if (seconds >= analyzedUntil) return undefined;
    const span = spans.find((s) => s.startSeconds <= seconds && seconds < s.endSeconds);
    return span ? { name: chordName(span), confidence: span.confidence } : null;
  };

  const bars: BarChords[] = [];
  for (let bar = Math.floor(startBeat / beatsPerBar); bar * beatsPerBar < endBeat; bar += 1) {
    const changes: ChordChange[] = [];
    for (let beat = 0; beat < beatsPerBar; beat += 1) {
      // The middle of the beat, or of what is left of it in a bar like 7/8.
      const middle = bar * beatsPerBar + (beat + Math.min(beat + 1, beatsPerBar)) / 2;
      const chord = soundingAt(middle);
      if (chord === undefined) continue;
      if (changes.length > 0 && changes.at(-1)!.chord?.name === chord?.name) continue;
      changes.push({ beat: beat + 1, chord });
    }
    if (changes.length > 0) bars.push({ bar: bar + 1, changes });
  }
  return bars;
}

function chordName({ root, quality }: Pick<ChordSpan, "root" | "quality">): string {
  return quality === "minor" ? `${root}m` : root;
}
