import { Midi } from "@tonejs/midi";
import {
  barsToBeats,
  createClipId,
  createNoteId,
  type MidiClip,
  type MidiNote,
  type Project,
  type TrackId,
} from "@/lib/project";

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
  startBar = 0,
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
  const startBeat = barsToBeats(startBar, project.timeSignature);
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
    for (const clip of track.clips) {
      for (const note of clip.notes) {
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

export function downloadMidi(buffer: ArrayBuffer, filename: string): void {
  const blob = new Blob([buffer], { type: "audio/midi" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
