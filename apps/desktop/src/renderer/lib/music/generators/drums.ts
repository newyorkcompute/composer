import {
  barRangeToBeatRange,
  createClipId,
  createNoteId,
  type BarRange,
  type MidiClip,
  type MidiNote,
  type Project,
} from "@/lib/project";
import { createRng, hashSeed } from "../seed";
import { assertValidNotes, clampVelocity } from "../validation";

export interface DrumGeneratorContext {
  project: Project;
  trackId: string;
  barRange: BarRange;
  seed?: number;
  preserveNotes?: readonly MidiNote[];
  style?: "fourOnFloor" | "breakbeat";
}

const KICK = 36;
const SNARE = 38;
const CLAP = 39;
const CH = 42;
const OH = 46;

function beatContext(ctx: DrumGeneratorContext) {
  const range = ctx.barRange ?? ctx.project.selection.barRange ?? { startBar: 0, endBar: 4 };
  const { startBeat, endBeat } = barRangeToBeatRange(
    range.startBar,
    range.endBar,
    ctx.project.timeSignature,
  );
  const barCount = range.endBar - range.startBar;
  const seed = ctx.seed ?? hashSeed("drums", ctx.project.id, range.startBar, range.endBar);
  return { startBeat, endBeat, barCount, seed, range };
}

export function generateDrumClip(ctx: DrumGeneratorContext): MidiClip {
  const { startBeat, endBeat, barCount, seed, range } = beatContext(ctx);
  const beatsPerBar = ctx.project.timeSignature.beatsPerBar;
  const rng = createRng(seed);
  const style = ctx.style ?? "fourOnFloor";
  const notes: MidiNote[] = [];

  for (let bar = 0; bar < barCount; bar++) {
    const barStart = startBeat + bar * beatsPerBar;

    if (style === "fourOnFloor") {
      for (let beat = 0; beat < beatsPerBar; beat++) {
        notes.push({
          id: createNoteId(`kick-${bar}-${beat}`),
          pitch: KICK,
          startBeat: barStart + beat,
          durationBeats: 0.25,
          velocity: clampVelocity(105 + (beat === 0 ? 5 : 0)),
        });
      }
      notes.push({
        id: createNoteId(`snare-${bar}`),
        pitch: SNARE,
        startBeat: barStart + 2,
        durationBeats: 0.25,
        velocity: 100,
      });
      for (let eighth = 0; eighth < beatsPerBar * 2; eighth++) {
        const off = eighth * 0.5;
        const open = eighth % 4 === 3 && rng() > 0.6;
        notes.push({
          id: createNoteId(`hat-${bar}-${eighth}`),
          pitch: open ? OH : CH,
          startBeat: barStart + off,
          durationBeats: 0.125,
          velocity: clampVelocity(open ? 80 : 65 + (eighth % 2) * 5),
        });
      }
    } else {
      const kickPattern = [0, 1.5, 2.75];
      for (const offset of kickPattern) {
        notes.push({
          id: createNoteId(`kick-${bar}-${offset}`),
          pitch: KICK,
          startBeat: barStart + offset,
          durationBeats: 0.25,
          velocity: 100,
        });
      }
      notes.push({
        id: createNoteId(`clap-${bar}`),
        pitch: CLAP,
        startBeat: barStart + 2,
        durationBeats: 0.25,
        velocity: 95,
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
    id: createClipId("gen-drums"),
    trackId: ctx.trackId,
    name: `Drums ${range.startBar + 1}-${range.endBar}`,
    startBeat,
    durationBeats: endBeat - startBeat,
    locked: false,
    notes,
  };
}
