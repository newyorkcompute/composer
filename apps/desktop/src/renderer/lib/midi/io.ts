import { Midi } from "@tonejs/midi";
import { expandedMidiClipNotes, type Project } from "@composer/song";
import { getInstrument, resolveTrackInstrumentId } from "@composer/song/instruments";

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
  const written = project.timeSignature;
  midi.header.timeSignatures.push({
    ticks: 0,
    timeSignature: [written.beatsPerBar, written.beatUnit],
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
