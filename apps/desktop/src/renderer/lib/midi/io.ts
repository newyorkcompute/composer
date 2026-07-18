import { Midi } from "@tonejs/midi";
import {
  createClipId,
  createNoteId,
  expandedMidiClipNotes,
  type MidiClip,
  type MidiNote,
  type Project,
  type TrackId,
} from "@/lib/project";
import { getInstrument, resolveTrackInstrumentId } from "@/lib/audio/instruments";

export function midiNotesToClipNotes(
  midiNotes: { midi: number; time: number; duration: number; velocity: number }[],
  clipStartBeat: number,
  tempo: number,
): MidiNote[] {
  const secondsPerBeat = 60 / tempo;
  return midiNotes.map((n) => ({
    id: createNoteId("import"),
    pitch: n.midi,
    startBeat: clipStartBeat + n.time / secondsPerBeat,
    durationBeats: Math.max(0.0625, n.duration / secondsPerBeat),
    velocity: Math.round(n.velocity * 127),
  }));
}

export class MidiImportError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MidiImportError";
  }
}

export function importMidiToClip(
  data: ArrayBuffer,
  trackId: TrackId,
  project: Project,
  startBeat = 0,
): MidiClip {
  const midi = new Midi(data);
  if (midi.tracks.length === 0) {
    throw new MidiImportError("MIDI file has no tracks.");
  }

  const track = midi.tracks.find((t) => t.notes.length > 0) ?? midi.tracks[0];
  if (track.notes.length === 0) {
    throw new MidiImportError("MIDI file contains no notes.");
  }

  const tempo = midi.header.tempos[0]?.bpm ?? project.tempo;
  const notes = midiNotesToClipNotes(
    track.notes.map((n) => ({
      midi: n.midi,
      time: n.time,
      duration: n.duration,
      velocity: n.velocity,
    })),
    startBeat,
    tempo,
  );
  const endBeat = notes.reduce(
    (max, n) => Math.max(max, n.startBeat + n.durationBeats),
    startBeat,
  );
  return {
    id: createClipId("import"),
    trackId,
    name: track.name || "Imported MIDI",
    startBeat,
    durationBeats: Math.max(endBeat - startBeat, project.timeSignature.beatsPerBar),
    locked: false,
    notes,
  };
}

export function projectHasExportableMidi(project: Project): boolean {
  for (const track of project.tracks) {
    if (track.kind !== "midi") continue;
    for (const clip of track.clips) {
      if (expandedMidiClipNotes(clip).length > 0) {
        return true;
      }
    }
  }
  return false;
}

export function exportProjectMidi(project: Project): ArrayBuffer {
  const midi = new Midi();
  midi.header.setTempo(project.tempo);
  midi.header.timeSignatures.push({
    ticks: 0,
    timeSignature: [project.timeSignature.beatsPerBar, project.timeSignature.beatUnit],
    measures: 0,
  });

  const secondsPerBeat = 60 / project.tempo;

  for (const track of project.tracks) {
    if (track.kind !== "midi") continue;
    const midiTrack = midi.addTrack();
    midiTrack.name = track.name;
    const instrument = getInstrument(resolveTrackInstrumentId(track));
    midiTrack.instrument.number = instrument.gmProgram;
    if (instrument.isDrumKit) {
      midiTrack.channel = 9;
    }
    for (const clip of track.clips) {
      for (const note of expandedMidiClipNotes(clip)) {
        midiTrack.addNote({
          midi: note.pitch,
          time: note.startBeat * secondsPerBeat,
          duration: note.durationBeats * secondsPerBeat,
          velocity: note.velocity / 127,
        });
      }
    }
  }

  return midi.toArray().buffer as ArrayBuffer;
}
