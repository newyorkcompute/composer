import {
  barRangeToBeatRange,
  createClipId,
  createNoteId,
  notesInBeatRange,
  type BarRange,
  type MidiClip,
  type MidiNote,
  type Project,
} from "@/lib/project";
import { nearestScalePitch, scaleDegreeToMidi } from "../scale";
import { createRng, hashSeed } from "../seed";
import { assertValidNotes, clampPitch, clampVelocity } from "../validation";

export interface MelodyGeneratorContext {
  project: Project;
  trackId: string;
  barRange: BarRange;
  seed?: number;
  sourceNotes: readonly MidiNote[];
  preserveNotes?: readonly MidiNote[];
}

function beatContext(ctx: MelodyGeneratorContext) {
  const range = ctx.barRange ?? ctx.project.selection.barRange ?? { startBar: 0, endBar: 4 };
  const { startBeat, endBeat } = barRangeToBeatRange(
    range.startBar,
    range.endBar,
    ctx.project.timeSignature,
  );
  const seed = ctx.seed ?? hashSeed("melody", ctx.project.id, range.startBar, range.endBar);
  return { startBeat, endBeat, seed, range };
}

function inferMelodyMotion(source: readonly MidiNote[]): number {
  if (source.length < 2) return 1;
  const sorted = [...source].sort((a, b) => a.startBeat - b.startBeat);
  const intervals: number[] = [];
  for (let i = 1; i < sorted.length; i++) {
    intervals.push(sorted[i].pitch - sorted[i - 1].pitch);
  }
  const avg = intervals.reduce((a, b) => a + b, 0) / intervals.length;
  if (avg > 1.5) return 2;
  if (avg < -1.5) return -2;
  return avg >= 0 ? 1 : -1;
}

export function generateMelodyContinuationClip(ctx: MelodyGeneratorContext): MidiClip {
  const { startBeat, endBeat, seed, range } = beatContext(ctx);
  const { key, scale } = ctx.project;
  const rng = createRng(seed);
  const sourceInRange = notesInBeatRange(ctx.sourceNotes, startBeat, endBeat);
  const preserved =
    ctx.preserveNotes?.filter((n) => n.startBeat >= startBeat && n.startBeat < endBeat) ?? [];

  const anchor =
    sourceInRange.length > 0
      ? [...sourceInRange].sort((a, b) => b.startBeat - a.startBeat)[0]
      : null;

  const motion = inferMelodyMotion(sourceInRange);
  const notes: MidiNote[] = [...preserved];

  if (anchor) {
    let cursor = anchor.startBeat + anchor.durationBeats;
    let degree = 4;
    let pitch = anchor.pitch;

    while (cursor < endBeat - 0.25) {
      const step = motion > 0 ? Math.abs(motion) : -Math.abs(motion);
      degree += step;
      pitch = clampPitch(scaleDegreeToMidi(key, scale, degree, 5));
      pitch = clampPitch(nearestScalePitch(pitch, key, scale));
      const duration = rng() > 0.7 ? 1 : 0.5;
      const velocity = clampVelocity(anchor.velocity + Math.floor(rng() * 10) - 5);
      notes.push({
        id: createNoteId(`mel-${cursor}`),
        pitch,
        startBeat: cursor,
        durationBeats: duration,
        velocity,
      });
      cursor += duration;
    }
  } else {
    let cursor = startBeat;
    let degree = 0;
    while (cursor < endBeat) {
      const pitch = clampPitch(scaleDegreeToMidi(key, scale, degree, 5));
      notes.push({
        id: createNoteId(`mel-${cursor}`),
        pitch,
        startBeat: cursor,
        durationBeats: 0.5,
        velocity: clampVelocity(90),
      });
      degree += motion;
      cursor += 0.5;
    }
  }

  assertValidNotes(notes);
  return {
    id: createClipId("gen-melody"),
    trackId: ctx.trackId,
    name: `Melody ${range.startBar + 1}-${range.endBar}`,
    startBeat,
    durationBeats: endBeat - startBeat,
    locked: false,
    notes,
  };
}
