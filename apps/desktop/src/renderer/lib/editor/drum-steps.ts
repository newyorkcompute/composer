import {
  createNoteId,
  hasDrumPads,
  samplesOnPads,
  normalizeMidiClipLoop,
  type Beat,
  type ClipId,
  type MidiClip,
  type MidiNote,
  type MidiTrack,
  type Project,
  type ProjectPatch,
  type Track,
} from "@composer/song";
import { extendProjectPatches } from "@composer/song/clip-edit";
import { isDrumKitId, resolveTrackInstrumentId, type DrumKitId } from "@composer/song/instruments";
import { barBeats, countedBeatLength } from "@composer/song/time-signature";
import { kitDrumName } from "@/lib/audio/recorded-drums";
import { MIDI_VELOCITY_MAX } from "@/lib/music/validation";
import { midiPitchLabel } from "./piano-roll";

/** A sixteenth note, as on most step sequencers. */
export const STEP_BEATS = 0.25;
/** How late full swing plays every second step, in beats: the last note of a triplet. */
const FULL_SWING_BEATS = STEP_BEATS / 3;
const MIN_HIT_BEATS = STEP_BEATS / 4;
const EPSILON = 1e-6;

/** Three quarters of full loudness, which leaves room for accents. */
export const NEW_HIT_VELOCITY = 95;
const MIN_STEP_VELOCITY = 13;

export type DrumRow = {
  /** What a new hit plays. */
  pitch: number;
  /** Every pitch whose notes show in the row, since some drums have two or more. */
  pitches: readonly number[];
  name: string;
  /** Rows that only show when they have hits, or when the user asks for all. */
  isExtra: boolean;
};

const MAIN_PITCHES = [36, 38, 39, 42, 46, 41, 48, 49];
const EXTRA_PITCHES = [45, 37, 51, 56];
/** The Basic Kit has no cymbals, side stick or cowbell. It plays a tom instead. */
const BASIC_KIT_TOMS = new Map([
  [41, "Low tom"],
  [45, "Mid tom"],
  [48, "High tom"],
]);

/** The kit whose drums a track plays. Null when a plugin or anything else plays its notes. */
export function drumKitOfTrack(track: Track | null | undefined): DrumKitId | null {
  if (track?.kind !== "midi" || track.plugin || !hasDrumPads(track)) return null;
  const instrument = resolveTrackInstrumentId(track);
  return isDrumKitId(instrument) ? instrument : null;
}

/** The sounds of a drum track from the top, and a row for any other pitch that the clip uses. */
export function drumRows(
  track: MidiTrack,
  kit: DrumKitId,
  notes: readonly Pick<MidiNote, "pitch">[],
): DrumRow[] {
  const samples = new Map(samplesOnPads(track).map(({ pitch, name }) => [pitch, name]));
  const kitName = (pitch: number) =>
    (kit === "drum-kit" ? BASIC_KIT_TOMS.get(pitch) : null) ?? kitDrumName(kit, pitch);
  const rows: DrumRow[] = [];
  const shown = new Set<number>();
  const addRow = (pitch: number, isExtra: boolean) => {
    if (shown.has(pitch)) return;
    const name = samples.get(pitch) ?? kitName(pitch);
    const pitches = samples.has(pitch) || name === null ? [pitch] : pitchesNamed(name, pitch);
    for (const covered of pitches) shown.add(covered);
    rows.push({ pitch, pitches, name: name ?? `Tom ${midiPitchLabel(pitch)}`, isExtra });
  };
  const pitchesNamed = (name: string, first: number) => [
    first,
    ...Array.from({ length: 128 }, (_, pitch) => pitch).filter(
      (pitch) => pitch !== first && !samples.has(pitch) && kitName(pitch) === name,
    ),
  ];

  const isInKit = (pitch: number) => samples.has(pitch) || kitName(pitch) !== null;
  for (const pitch of MAIN_PITCHES.filter(isInKit)) addRow(pitch, false);
  for (const pitch of [...samples.keys()].filter((key) => !EXTRA_PITCHES.includes(key))) {
    addRow(pitch, false);
  }
  for (const pitch of EXTRA_PITCHES.filter(isInKit)) addRow(pitch, true);
  const used = [...new Set(notes.map(({ pitch }) => pitch))].sort((a, b) => a - b);
  for (const pitch of used) addRow(pitch, true);
  return rows;
}

/** Where the steps of a clip are, among its notes. */
export type StepGrid = {
  /** Where the part that repeats starts, which can be later than the clip does. */
  startBeat: Beat;
  /** Length of what the clip plays before it repeats. */
  lengthBeats: Beat;
  stepCount: number;
  /** 0 is straight, 1 is a full triplet feel. */
  swing: number;
};

export function stepGrid(clip: MidiClip, swing: number): StepGrid {
  const { sourceStartBeat, loopLengthBeats: lengthBeats } = normalizeMidiClipLoop(clip);
  return {
    startBeat: sourceStartBeat,
    lengthBeats,
    stepCount: Math.max(1, Math.ceil(lengthBeats / STEP_BEATS - EPSILON)),
    swing,
  };
}

/** A swing picked for a clip, used while its beat has no off-beat hits to tell it from. */
export type ChosenSwing = { clipId: ClipId; swing: number };

/** The grid of a clip with the swing that its step sequencer shows. */
export function swungStepGrid(clip: MidiClip, chosen: ChosenSwing | null): StepGrid {
  const straight = stepGrid(clip, 0);
  const chosenSwing = chosen?.clipId === clip.id ? chosen.swing : 0;
  return { ...straight, swing: swingOfNotes(clip.notes, straight) ?? chosenSwing };
}

/** Steps in a bar and in a beat, at least one. A time signature can have shorter beats. */
export function stepsPerBarAndBeat(timeSignature: Project["timeSignature"]) {
  return {
    bar: Math.max(1, Math.round(barBeats(timeSignature) / STEP_BEATS)),
    beat: Math.max(1, Math.round(countedBeatLength(timeSignature) / STEP_BEATS)),
  };
}

function swingDelay(step: number, swing: number): Beat {
  return step % 2 === 1 ? swing * FULL_SWING_BEATS : 0;
}

function stepStart(step: number, grid: StepGrid): Beat {
  return grid.startBeat + step * STEP_BEATS + swingDelay(step, grid.swing);
}

/** The last place where a hit still fits in the beat. */
function latestHit({ startBeat, lengthBeats }: StepGrid): Beat {
  return startBeat + lengthBeats - MIN_HIT_BEATS;
}

/** The step a note is nearest to. Null when the clip doesn't play it. */
function stepOfNote(note: Pick<MidiNote, "startBeat">, grid: StepGrid): number | null {
  const local = note.startBeat - grid.startBeat;
  if (local < -EPSILON || local >= grid.lengthBeats - EPSILON) return null;
  const below = Math.floor(local / STEP_BEATS + EPSILON);
  const distance = (step: number) =>
    Math.abs(local - step * STEP_BEATS - swingDelay(step, grid.swing));
  // A hit right before the clip's end belongs to its last step, not to one past it.
  return below + 1 < grid.stepCount && distance(below + 1) < distance(below) ? below + 1 : below;
}

/**
 * The step that a hit played by hand belongs to, in whichever repeat of the clip, and how
 * many beats after the hit it plays. Negative when the hit was late. Null outside the clip.
 */
export function stepOfHit(
  songBeat: Beat,
  clip: Pick<MidiClip, "startBeat" | "durationBeats">,
  grid: StepGrid,
): { step: number; beatsUntil: number } | null {
  const local = songBeat - grid.startBeat;
  const clipEnd = clip.startBeat + clip.durationBeats;
  if (local < -EPSILON || songBeat >= clipEnd - EPSILON) return null;
  const sourceBeat = Math.max(0, local) % grid.lengthBeats;
  const below = Math.floor(sourceBeat / STEP_BEATS + EPSILON);
  const [nearest] = [below, below + 1]
    .map((step) =>
      // Right before the beat starts over, a hit is an early first step.
      step >= grid.stepCount
        ? { step: 0, beatsUntil: grid.lengthBeats - sourceBeat }
        : { step, beatsUntil: step * STEP_BEATS + swingDelay(step, grid.swing) - sourceBeat },
    )
    .sort((a, b) => Math.abs(a.beatsUntil) - Math.abs(b.beatsUntil));
  return nearest ?? null;
}

/** How late the clip's off-beat sixteenths are, as swing. Null when it has none. */
export function swingOfNotes(notes: readonly MidiNote[], grid: StepGrid): number | null {
  const delays = notes
    .flatMap((note) => {
      const step = stepOfNote(note, { ...grid, swing: 0 });
      return step !== null && step % 2 === 1
        ? [note.startBeat - grid.startBeat - step * STEP_BEATS]
        : [];
    })
    .sort((a, b) => a - b);
  if (delays.length === 0) return null;
  const swing = delays[Math.floor(delays.length / 2)]! / FULL_SWING_BEATS;
  return Math.round(Math.min(1, Math.max(0, swing)) * 100) / 100;
}

/** Moves the off-beat sixteenths to another swing. Each keeps how early or late it was played. */
export function withSwing(notes: readonly MidiNote[], grid: StepGrid, swing: number): MidiNote[] {
  const shift = (swing - grid.swing) * FULL_SWING_BEATS;
  if (shift === 0) return [...notes];
  return notes.map((note) => {
    if ((stepOfNote(note, grid) ?? 0) % 2 === 0) return note;
    // The beat wouldn't play a hit past its end.
    const latest = Math.max(note.startBeat, latestHit(grid));
    return { ...note, startBeat: Math.min(note.startBeat + shift, latest) };
  });
}

/** The velocity of each step that has a hit, the loudest where there are several. */
export function rowVelocities(
  notes: readonly MidiNote[],
  row: Pick<DrumRow, "pitches">,
  grid: StepGrid,
): ReadonlyMap<number, number> {
  const velocities = new Map<number, number>();
  const pitches = new Set(row.pitches);
  for (const note of notes) {
    if (!pitches.has(note.pitch)) continue;
    const step = stepOfNote(note, grid);
    if (step === null) continue;
    velocities.set(step, Math.max(note.velocity, velocities.get(step) ?? 0));
  }
  return velocities;
}

export type StepEdit = {
  row: Pick<DrumRow, "pitch" | "pitches">;
  steps: readonly number[];
  /** `draw` leaves steps that already have a hit as they are. */
  kind: "draw" | "erase" | "loudness";
  velocity: number;
};

export function editSteps(
  notes: readonly MidiNote[],
  { row, steps, kind, velocity }: StepEdit,
  grid: StepGrid,
): MidiNote[] {
  const edited = new Set(steps);
  const isEdited = (note: MidiNote) => {
    if (!row.pitches.includes(note.pitch)) return false;
    const step = stepOfNote(note, grid);
    return step !== null && edited.has(step);
  };
  if (kind === "erase") return notes.filter((note) => !isEdited(note));
  if (kind === "loudness") {
    return notes.map((note) => (isEdited(note) ? { ...note, velocity } : note));
  }
  const taken = rowVelocities(notes, row, grid);
  const added = steps.filter((step) => !taken.has(step));
  return [...notes, ...added.map((step) => newHit(row.pitch, step, velocity, grid))];
}

function newHit(pitch: number, step: number, velocity: number, grid: StepGrid): MidiNote {
  // The last step of an imported clip can be cut short.
  const startBeat = Math.min(stepStart(step, grid), latestHit(grid));
  const room = grid.startBeat + grid.lengthBeats - startBeat;
  return {
    id: createNoteId(),
    pitch,
    startBeat,
    durationBeats: Math.min(STEP_BEATS, room),
    velocity,
  };
}

/** Takes the row's hits away and puts one on every `interval`th step, or on none. */
export function fillRow(
  notes: readonly MidiNote[],
  row: DrumRow,
  interval: number | null,
  grid: StepGrid,
): MidiNote[] {
  const all = Array.from({ length: grid.stepCount }, (_, step) => step);
  const cleared = editSteps(notes, { row, steps: all, kind: "erase", velocity: 0 }, grid);
  if (interval === null) return cleared;
  const steps = all.filter((step) => step % interval === 0);
  return editSteps(cleared, { row, steps, kind: "draw", velocity: NEW_HIT_VELOCITY }, grid);
}

export function loudnessPercent(velocity: number): number {
  return Math.round((velocity / MIDI_VELOCITY_MAX) * 100);
}

/** In steps of 5%, never so soft that a hit looks empty. */
export function clampStepVelocity(velocity: number): number {
  const percent = Math.round(((velocity / MIDI_VELOCITY_MAX) * 100) / 5) * 5;
  const rounded = Math.round((percent / 100) * MIDI_VELOCITY_MAX);
  return Math.min(MIDI_VELOCITY_MAX, Math.max(MIN_STEP_VELOCITY, rounded));
}

/**
 * Notes that fill `lengthBeats`, repeating the clip's own as often as it takes. An
 * imported clip can end with its last note, so the repeats start on a bar or a beat.
 */
function repeatedNotes(clip: MidiClip, lengthBeats: Beat, beatsPerBar: Beat): MidiNote[] {
  const { sourceStartBeat, loopLengthBeats: sourceLength } = normalizeMidiClipLoop(clip);
  const unit = sourceLength > beatsPerBar ? beatsPerBar : 1;
  const repeatLength = Math.ceil(sourceLength / unit - EPSILON) * unit;
  const source = clip.notes.filter(({ startBeat }) => {
    const local = startBeat - sourceStartBeat;
    return local >= -EPSILON && local < sourceLength - EPSILON;
  });
  const repeats = Math.ceil(lengthBeats / repeatLength - EPSILON);
  return Array.from({ length: repeats }, (_, repeat) =>
    source.flatMap((note) => {
      const startBeat = note.startBeat + repeat * repeatLength;
      const room = sourceStartBeat + lengthBeats - startBeat;
      if (room <= EPSILON) return [];
      return [
        {
          ...note,
          id: repeat === 0 ? note.id : createNoteId(),
          startBeat,
          durationBeats: Math.min(note.durationBeats, room),
        },
      ];
    }),
  ).flat();
}

/**
 * Makes the beat of a clip longer or shorter. A longer beat starts as a repeat of the
 * shorter one. The clip keeps its length in the song and loops the beat, unless it is
 * too short for it.
 */
export function beatLengthPatches(
  project: Project,
  clip: MidiClip,
  lengthBeats: Beat,
  notes: readonly MidiNote[] = repeatedNotes(
    clip,
    lengthBeats,
    barBeats(project.timeSignature),
  ),
): ProjectPatch[] {
  const beatEnd = normalizeMidiClipLoop(clip).loopOffsetBeats + lengthBeats;
  const durationBeats = Math.max(clip.durationBeats, beatEnd);
  const loops = durationBeats > beatEnd + EPSILON;
  return [
    ...extendProjectPatches(project, clip.startBeat + durationBeats),
    {
      type: "replaceMidiClip",
      trackId: clip.trackId,
      clipId: clip.id,
      clip: {
        ...clip,
        notes,
        durationBeats,
        loopLengthBeats: loops ? lengthBeats : undefined,
      },
    },
  ];
}

/** Whether a beat of this length fits before the track's next clip. */
export function beatFits(
  clips: readonly Pick<MidiClip, "startBeat">[],
  clip: MidiClip,
  lengthBeats: Beat,
): boolean {
  const { sourceStartBeat, clipEndBeat } = normalizeMidiClipLoop(clip);
  const end = sourceStartBeat + lengthBeats;
  return (
    end <= clipEndBeat + EPSILON ||
    clips.every(({ startBeat }) => startBeat <= clip.startBeat || end <= startBeat + EPSILON)
  );
}

/** The first bar line from `beat` on with room for a clip between the track's others. */
export function freeBarFrom(
  clips: readonly Pick<MidiClip, "startBeat" | "durationBeats">[],
  beat: Beat,
  lengthBeats: Beat,
  beatsPerBar: Beat,
): Beat {
  let start = Math.floor(beat / beatsPerBar + EPSILON) * beatsPerBar;
  for (const clip of [...clips].sort((a, b) => a.startBeat - b.startBeat)) {
    const end = clip.startBeat + clip.durationBeats;
    const overlaps = clip.startBeat < start + lengthBeats - EPSILON && end > start + EPSILON;
    if (overlaps) start = Math.ceil(end / beatsPerBar - EPSILON) * beatsPerBar;
  }
  return start;
}

/** The step under the playhead, in whichever repeat of the clip it is. */
export function playingStep(
  projectBeat: Beat,
  { startBeat, lengthBeats }: Pick<StepGrid, "startBeat" | "lengthBeats">,
  clipEndBeat: Beat,
): number | null {
  const local = projectBeat - startBeat;
  if (local < -EPSILON || projectBeat >= clipEndBeat - EPSILON) return null;
  return Math.floor((Math.max(0, local) % lengthBeats) / STEP_BEATS + EPSILON);
}
