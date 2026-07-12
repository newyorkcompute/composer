import {
  barRangeToBeatRange,
  createClipId,
  createNoteId,
  type BarRange,
  type MidiClip,
  type MidiNote,
  type Project,
} from "@/lib/project";
import { chordDegreesForBars, scaleDegreeToMidi } from "../scale";
import { hashSeed } from "../seed";
import { assertValidNotes, clampVelocity } from "../validation";

export interface BassGeneratorContext {
  project: Project;
  trackId: string;
  barRange: BarRange;
  seed?: number;
  preserveNotes?: readonly MidiNote[];
  chordDegrees?: readonly number[];
}

function beatContext(ctx: BassGeneratorContext) {
  const range = ctx.barRange ?? ctx.project.selection.barRange ?? { startBar: 0, endBar: 4 };
  const { startBeat, endBeat } = barRangeToBeatRange(
    range.startBar,
    range.endBar,
    ctx.project.timeSignature,
  );
  const barCount = range.endBar - range.startBar;
  const seed = ctx.seed ?? hashSeed("bass", ctx.project.id, range.startBar, range.endBar);
  return { startBeat, endBeat, barCount, seed, range };
}

export function generateBassClip(ctx: BassGeneratorContext): MidiClip {
  const { startBeat, endBeat, barCount, seed, range } = beatContext(ctx);
  const { key, scale, timeSignature } = ctx.project;
  const beatsPerBar = timeSignature.beatsPerBar;
  const degrees =
    ctx.chordDegrees ?? chordDegreesForBars(barCount, scale, seed % 8);
  const notes: MidiNote[] = [];

  for (let bar = 0; bar < barCount; bar++) {
    const barStart = startBeat + bar * beatsPerBar;
    const root = scaleDegreeToMidi(key, scale, degrees[bar], 2);
    const pattern = [0, 0.5, 1.5, 2, 3];
    for (let i = 0; i < pattern.length; i++) {
      notes.push({
        id: createNoteId(`bass-${bar}-${i}`),
        pitch: root,
        startBeat: barStart + pattern[i],
        durationBeats: 0.45,
        velocity: clampVelocity(88 + (i % 2) * 6),
      });
    }
  }

  if (ctx.preserveNotes?.length) {
    notes.push(
      ...ctx.preserveNotes.filter((n) => n.startBeat >= startBeat && n.startBeat < endBeat),
    );
  }

  assertValidNotes(notes);
  return {
    id: createClipId("gen-bass"),
    trackId: ctx.trackId,
    name: `Bass ${range.startBar + 1}-${range.endBar}`,
    startBeat,
    durationBeats: endBeat - startBeat,
    locked: false,
    notes,
  };
}
