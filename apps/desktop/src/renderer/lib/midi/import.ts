import { Midi, type Track as MidiFileTrack } from "@tonejs/midi";
import {
  barBeats,
  parseTimeSignature,
  timeSignatureLabel,
} from "@composer/desktop/shared/time-signature";
import { MAX_NOTES_PER_CLIP } from "@composer/desktop/shared/project-file";
import {
  createNoteId,
  MAX_TEMPO,
  MIN_TEMPO,
  normalizeTrackName,
  type Beat,
  type MidiNote,
  type Project,
  type TimeSignature,
} from "@/lib/project";

const MIN_NOTE_BEATS = 0.0625;

export class MidiImportError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MidiImportError";
  }
}

/** One instrument's notes in a MIDI file. */
export type MidiFilePart = {
  /** Null when the file does not name it. */
  name: string | null;
  isDrums: boolean;
  /** General MIDI program 0–127. Files that don't choose a sound also have 0. */
  program: number;
  notes: MidiNote[];
  durationBeats: Beat;
};

export type MidiFileImport = {
  parts: MidiFilePart[];
  /** The tempo to play it at: the file's in an empty project, otherwise the project's. */
  tempo: number;
  /** Chosen the same way as the tempo. */
  timeSignature: TimeSignature;
  /** What the project can't hold, as sentences without their subject, which is the file. */
  caveats: string[];
};

/** Read every track that has notes, starting at `startBeat` of the project. */
export function readMidiFile(
  data: Uint8Array,
  project: Pick<Project, "tempo" | "timeSignature" | "tracks">,
  startBeat: Beat,
): MidiFileImport {
  const midi = new Midi(data);
  if (!midi.header.ppq) {
    throw new MidiImportError(
      "This MIDI file is timed in video frames, not beats. Export it with beat timing, then try again.",
    );
  }

  const parts = groupByFileTrack(midi.tracks).flatMap((group) => {
    const played = group.filter((track) => track.notes.length > 0);
    return played.map((track): MidiFilePart => {
      const isDrums = track.instrument.percussion;
      const soundName = isDrums ? "Drums" : capitalize(track.instrument.name);
      const notes = clipNotes(track, midi.header.ppq, startBeat);
      return {
        // One file track can hold a whole band, and then its name fits none of the parts.
        name: normalizeTrackName(played.length === 1 ? group[0].name : soundName),
        isDrums,
        program: track.instrument.number,
        notes,
        durationBeats: notes.reduce(
          (longest, note) => Math.max(longest, note.startBeat + note.durationBeats - startBeat),
          barBeats(project.timeSignature),
        ),
      };
    });
  });
  if (parts.length === 0) throw new MidiImportError("MIDI file contains no notes.");

  const fileTempo = roundTempo(openingEvent(midi.header.tempos)?.bpm ?? project.tempo);
  const adoptsTempo =
    project.tracks.length === 0 && fileTempo >= MIN_TEMPO && fileTempo <= MAX_TEMPO;
  const tempo = adoptsTempo ? fileTempo : project.tempo;
  const fileMeter = openingEvent(midi.header.timeSignatures)?.timeSignature.join("/");
  const timeSignature =
    (project.tracks.length === 0 && fileMeter && parseTimeSignature(fileMeter)) ||
    project.timeSignature;
  const caveats = findCaveats(midi, { tempo, timeSignature });
  return { parts, tempo, timeSignature, caveats };
}

/**
 * The parser splits a file track that uses several channels or sounds, and only the
 * first piece keeps the track's name and its end marker.
 */
function groupByFileTrack(tracks: readonly MidiFileTrack[]): MidiFileTrack[][] {
  const groups: MidiFileTrack[][] = [];
  for (const track of tracks) {
    const group = groups.at(-1);
    if (group && track.endOfTrackTicks === undefined) group.push(track);
    else groups.push([track]);
  }
  return groups;
}

/** Ticks count beats, so notes stay on the grid whatever tempo the file has. */
function clipNotes(track: MidiFileTrack, ppq: number, startBeat: Beat): MidiNote[] {
  return track.notes.slice(0, MAX_NOTES_PER_CLIP).map((note) => ({
    id: createNoteId("import"),
    pitch: note.midi,
    startBeat: startBeat + note.ticks / ppq,
    durationBeats: Math.max(MIN_NOTE_BEATS, note.durationTicks / ppq),
    velocity: Math.round(note.velocity * 127),
  }));
}

function findCaveats(
  { header, tracks }: Midi,
  project: Pick<Project, "tempo" | "timeSignature">,
): string[] {
  const tempo = openingAndChanges(header.tempos, ({ bpm }) => String(roundTempo(bpm)));
  const meter = openingAndChanges(header.timeSignatures, ({ timeSignature }) =>
    timeSignature.join("/"),
  );
  const projectTempo = String(roundTempo(project.tempo));
  const projectMeter = timeSignatureLabel(project.timeSignature);
  const usesController = (number: number) =>
    tracks.some((track) => track.controlChanges[number]?.some(({ value }) => value > 0));

  const leftOut = [
    tempo.changes && "tempo changes",
    meter.changes && "time signature changes",
    usesController(64) && "sustain pedal",
    tracks.some((track) => track.pitchBends.some(({ value }) => value !== 0)) && "pitch bend",
    (usesController(7) || usesController(11)) && "volume",
    usesController(10) && "pan",
    usesController(1) && "mod wheel",
  ].filter((item) => item !== false);

  return [
    leftOut.length > 0 && `was imported without its ${LIST_FORMAT.format(leftOut)}.`,
    tempo.opening !== undefined &&
      tempo.opening !== projectTempo &&
      `was written at ${tempo.opening} BPM and plays at your project's ${projectTempo} BPM.`,
    meter.opening !== undefined &&
      meter.opening !== projectMeter &&
      `is in ${meter.opening} and your project is in ${projectMeter}, so the bar lines don't match.`,
    tracks.some((track) => track.notes.length > MAX_NOTES_PER_CLIP) &&
      `has too many notes, so only the first ${MAX_NOTES_PER_CLIP.toLocaleString("en-US")} of each track were kept.`,
  ].filter((caveat) => caveat !== false);
}

const LIST_FORMAT = new Intl.ListFormat("en-GB");

function openingEvent<T extends { ticks: number }>(events: readonly T[]): T | undefined {
  return events.findLast((event) => event.ticks === 0) ?? events[0];
}

/** The setting a file starts with, and whether it moves away from it later. */
function openingAndChanges<T extends { ticks: number }>(
  events: readonly T[],
  describe: (event: T) => string,
): { opening?: string; changes: boolean } {
  const first = openingEvent(events);
  if (!first) return { changes: false };
  const opening = describe(first);
  return {
    opening,
    changes: events.some((event) => event.ticks > 0 && describe(event) !== opening),
  };
}

function roundTempo(bpm: number): number {
  return Math.round(bpm * 10) / 10;
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}
