import { MAX_NOTES_PER_CLIP } from "@composer/desktop/shared/project-file";
import { hearNotes } from "@/lib/audio/hear-notes";
import { PITCH_SAMPLE_RATE } from "@/lib/audio/pitch-track";
import {
  createClipId,
  createEmptyMidiTrack,
  createNoteId,
  normalizeTrackName,
  type AudioClip,
  type MidiTrack,
} from "@/lib/project";
import { readClipPass } from "./clip-pass-audio";

const NOTE_VELOCITY = 90;
const MAX_MIDI_PITCH = 127;

/**
 * A new track that plays the melody of an audio clip at the same place, or null when
 * none is heard. Notes keep the timing they were sung or played with.
 */
export async function turnClipIntoNotes(
  clip: AudioClip,
  tempoBpm: number,
): Promise<MidiTrack | null> {
  const { samples, passBeats, secondsPerBeat } = await readClipPass(
    clip,
    tempoBpm,
    PITCH_SAMPLE_RATE,
  );
  const played = samples.slice();
  if (clip.reversedFromBeats !== undefined) played.reverse();
  const heard = await hearNotes(played);
  if (heard.length === 0) return null;

  const track = createEmptyMidiTrack(normalizeTrackName(`${clip.name} notes`)!);
  const notes = heard.slice(0, MAX_NOTES_PER_CLIP).map((note) => {
    const startBeats = note.startSeconds / secondsPerBeat;
    const endBeats = Math.min(passBeats, note.endSeconds / secondsPerBeat);
    return {
      id: createNoteId(),
      pitch: Math.min(MAX_MIDI_PITCH, Math.max(0, note.pitch + (clip.pitchSemitones ?? 0))),
      startBeat: clip.startBeat + startBeats,
      durationBeats: endBeats - startBeats,
      velocity: NOTE_VELOCITY,
    };
  });
  return {
    ...track,
    clips: [
      {
        id: createClipId(),
        trackId: track.id,
        name: track.name,
        startBeat: clip.startBeat,
        durationBeats: clip.durationBeats,
        loopLengthBeats: clip.loopLengthBeats,
        notes,
        locked: false,
      },
    ],
  };
}
