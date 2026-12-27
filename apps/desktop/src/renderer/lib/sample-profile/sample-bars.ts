import { DRUMS, type Drum } from "@composer/listen/detect-drums";
import type { AudioClip } from "@composer/song";
import { transposeProfile, type SampleProfile } from "@composer/song/sample-profile";
import { chordChart, type ChordChange } from "@/lib/audio/chord-timeline";
import { audioAnalysisClipContext, playedSourceBeats } from "@/lib/audio/audio-analysis-range";
import { songBeatAt } from "@/lib/audio/clip-file-time";
import { midiPitchLabel } from "@/lib/editor/piano-roll";

/** Drum patterns are written in sixteenths. */
const STEPS_PER_BEAT = 4;

export interface BassNote {
  /** Counted from 1 at the start of the bar, in quarter notes. */
  beat: number;
  beats: number;
  name: string;
}

export interface SampleBar {
  /** As the user counts bars, from 1. */
  bar: number;
  chords: ChordChange[];
  bass: BassNote[];
  /** One character per sixteenth, "x" for a hit. Only the drums that play in the bar. */
  drums: Partial<Record<Drum, string>>;
}

interface Timeline {
  tempoBpm: number;
  beatsPerBar: number;
}

/** What a clip plays in each bar of the song, once through its loop. */
export function sampleBars(
  profile: SampleProfile,
  clip: AudioClip,
  { tempoBpm, beatsPerBar }: Timeline,
): SampleBar[] {
  const played = transposeProfile(profile, clip.pitchSemitones ?? 0);
  const bars = new Map<number, SampleBar>();
  const barAt = (bar: number) => {
    const known = bars.get(bar) ?? { bar, chords: [], bass: [], drums: {} };
    bars.set(bar, known);
    return known;
  };
  for (const { bar, changes } of chordChart(played, clip, {
    tempoBpm,
    beatsPerBar,
  })) {
    barAt(bar).chords = changes;
  }

  const stepsPerBar = Math.round(beatsPerBar * STEPS_PER_BEAT);
  const passEnd = clip.startBeat + playedSourceBeats(audioAnalysisClipContext(clip));
  /** The nearest sixteenth, which can be the first one of the next bar. */
  const stepAt = (songBeat: number) => {
    const step = Math.round(songBeat * STEPS_PER_BEAT);
    if (step >= passEnd * STEPS_PER_BEAT) return null;
    return { bar: Math.floor(step / stepsPerBar) + 1, step: step % stepsPerBar };
  };

  for (const { pitch, startSeconds, endSeconds } of played.bass ?? []) {
    const edges = [startSeconds, endSeconds].map((seconds) => songBeatAt(clip, tempoBpm, seconds));
    // A reversed clip plays a note from its end, and a cut-off end lasts until the clip's.
    const start = clip.reversedFromBeats === undefined ? edges[0] : edges[1];
    const end = clip.reversedFromBeats === undefined ? edges[1] : edges[0];
    const at = start == null ? null : stepAt(start);
    if (start == null || !at) continue;
    const beats = Math.round(((end ?? start) - start) * STEPS_PER_BEAT) / STEPS_PER_BEAT;
    barAt(at.bar).bass.push({
      beat: at.step / STEPS_PER_BEAT + 1,
      beats: Math.max(1 / STEPS_PER_BEAT, beats),
      name: midiPitchLabel(pitch),
    });
  }

  for (const { drum, seconds } of played.drums ?? []) {
    const songBeat = songBeatAt(clip, tempoBpm, seconds);
    const at = songBeat === null ? null : stepAt(songBeat);
    if (!at) continue;
    const { drums } = barAt(at.bar);
    const pattern = drums[drum] ?? ".".repeat(stepsPerBar);
    drums[drum] = `${pattern.slice(0, at.step)}x${pattern.slice(at.step + 1)}`;
  }

  return [...bars.values()].toSorted((a, b) => a.bar - b.bar);
}

export interface DrumPattern {
  /** The bars that play it, from 1. */
  bars: number[];
  drums: SampleBar["drums"];
}

/** Each different drum bar once, the most used first. */
export function drumPatterns(bars: readonly SampleBar[]): DrumPattern[] {
  const patterns = new Map<string, DrumPattern>();
  for (const { bar, drums } of bars) {
    const key = DRUMS.map((drum) => drums[drum] ?? "").join("|");
    if (!DRUMS.some((drum) => drums[drum])) continue;
    const known = patterns.get(key);
    if (known) known.bars.push(bar);
    else patterns.set(key, { bars: [bar], drums });
  }
  return [...patterns.values()].toSorted((a, b) => b.bars.length - a.bars.length);
}

/** Neighbors are joined: "1–3, 5". */
export function formatBarList(bars: readonly number[]): string {
  const runs: { first: number; last: number }[] = [];
  for (const bar of bars) {
    const run = runs.at(-1);
    if (run && bar === run.last + 1) run.last = bar;
    else runs.push({ first: bar, last: bar });
  }
  return runs
    .map(({ first, last }) => (first === last ? `${first}` : `${first}–${last}`))
    .join(", ");
}
