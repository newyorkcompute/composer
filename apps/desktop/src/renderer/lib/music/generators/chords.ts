import {
  barRangeToBeatRange,
  createClipId,
  createNoteId,
  type BarRange,
  type MidiClip,
  type MidiNote,
  type Project,
} from "@/lib/project";
import { chordDegreesForBars, triadPitches } from "../scale";
import { hashSeed } from "../seed";
import { assertValidNotes, clampVelocity } from "../validation";

export interface GeneratorContext {
  project: Project;
  trackId: string;
  barRange: BarRange;
  seed?: number;
  preserveNotes?: readonly MidiNote[];
}

function resolveBarRange(ctx: GeneratorContext): BarRange {
  return ctx.barRange ?? ctx.project.selection.barRange ?? { startBar: 0, endBar: 4 };
}

function beatContext(ctx: GeneratorContext) {
  const range = resolveBarRange(ctx);
  const { startBeat, endBeat } = barRangeToBeatRange(
    range.startBar,
    range.endBar,
    ctx.project.timeSignature,
  );
  const barCount = range.endBar - range.startBar;
  const seed = ctx.seed ?? hashSeed("chords", ctx.project.id, range.startBar, range.endBar);
  return { startBeat, endBeat, barCount, seed, range };
}

export function generateChordClip(ctx: GeneratorContext): MidiClip {
  const { startBeat, endBeat, barCount, seed, range } = beatContext(ctx);
  const { key, scale, timeSignature } = ctx.project;
  const beatsPerBar = timeSignature.beatsPerBar;
  const degrees = chordDegreesForBars(barCount, scale, seed % 8);
  const notes: MidiNote[] = [];

  for (let bar = 0; bar < barCount; bar++) {
    const barStart = startBeat + bar * beatsPerBar;
    const [r, t, f] = triadPitches(key, scale, degrees[bar], 4);
    const velocity = clampVelocity(72 + (bar % 3) * 4);
    for (const [idx, pitch] of [r, t, f].entries()) {
      notes.push({
        id: createNoteId(`chord-${bar}-${idx}`),
        pitch,
        startBeat: barStart,
        durationBeats: beatsPerBar,
        velocity,
      });
    }
  }

  if (ctx.preserveNotes?.length) {
    const preserved = ctx.preserveNotes.filter(
      (n) => n.startBeat >= startBeat && n.startBeat < endBeat,
    );
    notes.push(...preserved);
  }

  assertValidNotes(notes);
  return {
    id: createClipId("gen-chords"),
    trackId: ctx.trackId,
    name: `Chords ${range.startBar + 1}-${range.endBar}`,
    startBeat,
    durationBeats: endBeat - startBeat,
    locked: false,
    notes,
  };
}
