import {
  Accidental,
  Beam,
  Dot,
  Formatter,
  Renderer,
  Stave,
  StaveNote,
  Voice,
} from "vexflow";
import type { NoteName, ScaleName } from "@composer/desktop/shared/music-theory";
import { durationToVexFlowType } from "./duration";
import { midiPitchToSpelling, type PitchSpelling } from "./pitch-spelling";
import type { ScoreEvent, ScoreModel } from "./midi-to-score";

const MEASURE_WIDTH = 220;
const STAVE_X = 10;
const STAVE_Y = 40;
const STAVE_HEIGHT = 140;

export type ScoreRenderHit = {
  noteIds: readonly string[];
  x: number;
  y: number;
  width: number;
  height: number;
};

export type ScoreRenderResult = {
  width: number;
  height: number;
  hits: ScoreRenderHit[];
};

function spellingToVexKey(spelling: PitchSpelling): string {
  const accidental =
    spelling.alter === 1
      ? "#"
      : spelling.alter === 2
        ? "##"
        : spelling.alter === -1
          ? "b"
          : spelling.alter === -2
            ? "bb"
            : "";
  return `${spelling.step.toLowerCase()}${accidental}/${spelling.octave}`;
}

function alterToAccidental(alter: number): string | null {
  if (alter === 1) return "#";
  if (alter === 2) return "##";
  if (alter === -1) return "b";
  if (alter === -2) return "bb";
  return null;
}

function keySignatureForFifths(fifths: number): string {
  const sharpKeys = ["C", "G", "D", "A", "E", "B", "F#", "C#"];
  const flatKeys = ["C", "F", "Bb", "Eb", "Ab", "Db", "Gb", "Cb"];
  if (fifths >= 0) return sharpKeys[Math.min(fifths, 7)] ?? "C";
  return flatKeys[Math.min(-fifths, 7)] ?? "C";
}

function createStaveNote(
  event: ScoreEvent,
  key: NoteName,
  scale: ScaleName,
  clef: "treble" | "bass",
): StaveNote {
  const duration = durationToVexFlowType(event.type, event.dots);
  if (event.kind === "rest") {
    const rest = new StaveNote({
      keys: [clef === "bass" ? "d/3" : "b/4"],
      duration: `${duration}r`,
      clef,
    });
    if (event.dots > 0) {
      Dot.buildAndAttach([rest], { all: true });
    }
    return rest;
  }

  const spellings = event.pitches
    .map((pitch) => midiPitchToSpelling(pitch, key, scale))
    .sort((a, b) => a.octave * 12 + stepPc(a) - (b.octave * 12 + stepPc(b)));
  const keys = spellings.map(spellingToVexKey);
  const note = new StaveNote({
    keys,
    duration,
    clef,
    autoStem: true,
  });

  for (let i = 0; i < spellings.length; i++) {
    const accidental = alterToAccidental(spellings[i]!.alter);
    if (accidental) {
      note.addModifier(new Accidental(accidental), i);
    }
  }

  if (event.dots > 0) {
    Dot.buildAndAttach([note], { all: true });
  }

  return note;
}

function stepPc(spelling: PitchSpelling): number {
  const base: Record<PitchSpelling["step"], number> = {
    C: 0,
    D: 2,
    E: 4,
    F: 5,
    G: 7,
    A: 9,
    B: 11,
  };
  return base[spelling.step] + spelling.alter;
}

function tickableBeats(event: ScoreEvent, beatUnit: number): number {
  const quarterBeats = 4 / beatUnit;
  const typeBeats: Record<ScoreEvent["type"], number> = {
    whole: 4,
    half: 2,
    quarter: 1,
    eighth: 0.5,
    "16th": 0.25,
    "32nd": 0.125,
  };
  let beats = typeBeats[event.type] * quarterBeats;
  let fragment = beats;
  for (let i = 0; i < event.dots; i++) {
    fragment /= 2;
    beats += fragment;
  }
  return beats;
}

/**
 * Render a score model into an SVG container with VexFlow.
 * Clears the container first. Returns hit targets for note selection.
 */
export function renderScoreModelToSvg(
  container: HTMLDivElement,
  model: ScoreModel,
  options: {
    selectedNoteIds?: ReadonlySet<string>;
    measureWidth?: number;
  } = {},
): ScoreRenderResult {
  container.replaceChildren();
  const measureWidth = options.measureWidth ?? MEASURE_WIDTH;
  const measures = model.measures.length > 0 ? model.measures : [];
  const measureCount = Math.max(1, measures.length);
  const width = STAVE_X * 2 + measureCount * measureWidth;
  const height = STAVE_HEIGHT;

  const renderer = new Renderer(container, Renderer.Backends.SVG);
  renderer.resize(width, height);
  const context = renderer.getContext();
  // Resolve CSS color once — SVG canvas context does not honor `currentColor`.
  const ink =
    typeof window !== "undefined"
      ? getComputedStyle(container).color || "#e8e8ea"
      : "#e8e8ea";
  context.setFillStyle(ink);
  context.setStrokeStyle(ink);

  const hits: ScoreRenderHit[] = [];
  const selected = options.selectedNoteIds;

  if (measures.length === 0) {
    const stave = new Stave(STAVE_X, STAVE_Y, measureWidth);
    stave.addClef(model.clef);
    stave.addTimeSignature(`${model.beatsPerBar}/${model.beatUnit}`);
    stave
      .addKeySignature(keySignatureForFifths(model.fifths))
      .setContext(context)
      .draw();
    return { width, height, hits };
  }

  for (let i = 0; i < measures.length; i++) {
    const measure = measures[i]!;
    const x = STAVE_X + i * measureWidth;
    const stave = new Stave(x, STAVE_Y, measureWidth);
    if (i === 0) {
      stave.addClef(model.clef);
      stave.addTimeSignature(`${model.beatsPerBar}/${model.beatUnit}`);
      stave.addKeySignature(keySignatureForFifths(model.fifths));
    }
    stave.setContext(context).draw();

    const events =
      measure.events.length > 0
        ? measure.events
        : ([
            {
              kind: "rest",
              startBeat: measure.startBeat,
              durationBeats: model.beatsPerBar,
              type: "whole",
              dots: 0,
            },
          ] satisfies ScoreEvent[]);

    const tickables = events.map((event) => {
      const note = createStaveNote(event, model.key, model.scale, model.clef);
      if (
        event.kind === "note" &&
        selected &&
        event.noteIds.some((id) => selected.has(id))
      ) {
        const accent =
          typeof window !== "undefined"
            ? getComputedStyle(document.documentElement)
                .getPropertyValue("--primary")
                .trim() || "#6ea8fe"
            : "#6ea8fe";
        note.setStyle({
          fillStyle: accent,
          strokeStyle: accent,
        });
      }
      return note;
    });

    const totalTicks = events.reduce(
      (sum, event) => sum + tickableBeats(event, model.beatUnit),
      0,
    );
    const voice = new Voice({
      numBeats: Math.max(totalTicks, model.beatsPerBar),
      beatValue: model.beatUnit,
    }).setStrict(false);
    voice.addTickables(tickables);

    const beamable = tickables.filter((note, index) => {
      const event = events[index];
      return (
        event?.kind === "note" &&
        (event.type === "eighth" ||
          event.type === "16th" ||
          event.type === "32nd")
      );
    });
    const beams = beamable.length > 1 ? Beam.generateBeams(beamable) : [];

    new Formatter().joinVoices([voice]).formatToStave([voice], stave);
    voice.draw(context, stave);
    for (const beam of beams) {
      beam.setContext(context).draw();
    }

    for (let eventIndex = 0; eventIndex < events.length; eventIndex++) {
      const event = events[eventIndex];
      const tickable = tickables[eventIndex];
      if (!event || event.kind !== "note" || !tickable) continue;
      const box = tickable.getBoundingBox();
      if (!box) continue;
      hits.push({
        noteIds: event.noteIds,
        x: box.getX(),
        y: box.getY(),
        width: Math.max(12, box.getW()),
        height: Math.max(12, box.getH()),
      });
    }
  }

  return { width, height, hits };
}
