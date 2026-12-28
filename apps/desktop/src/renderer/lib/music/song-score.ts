import {
  chordsOfBar,
  isAceMusicChord,
  writeAceMusicScore,
} from "@composer/ai-music/ace-music-score";
import { expandedMidiClipNotes } from "@composer/song/clip-loop";
import { barBeats } from "@composer/song/time-signature";
import type { Project } from "@composer/song/types";

export interface FollowInput {
  /** The chords of each bar, such as "Am" or "Am F". A shorter list repeats. */
  chords?: readonly string[];
  /** A MIDI track whose top notes are the melody. */
  melodyTrackId?: string;
}

interface ScoreRange {
  startBar: number;
  barCount: number;
  isSung: boolean;
}

/** Writes down the chords and melody that new music should follow, or says why it can't. */
export function writeSongScore(
  project: Project,
  { chords = [], melodyTrackId }: FollowInput,
  { startBar, barCount, isSung }: ScoreRange,
): { score: string } | { error: string } {
  if (chords.length === 0 && !melodyTrackId) {
    return { error: "Give the chords or a melody track to follow. Nothing was generated." };
  }
  const unknown = chords.flatMap(chordsOfBar).find((chord) => !isAceMusicChord(chord));
  if (unknown !== undefined) {
    return {
      error: `ACE Music can't read the chord "${unknown}". Write each bar like "Am", "Bbmaj7" or "Am F", or "-" for no chord. Nothing was generated.`,
    };
  }

  const beatsPerBar = barBeats(project.timeSignature);
  const startBeat = startBar * beatsPerBar;
  const endBeat = startBeat + barCount * beatsPerBar;
  const track = project.tracks.find(({ id }) => id === melodyTrackId);
  if (melodyTrackId && track?.kind !== "midi") {
    return { error: "The melody has to be on a MIDI track of this song. Nothing was generated." };
  }
  const melody =
    track?.kind === "midi"
      ? track.clips
          .flatMap(expandedMidiClipNotes)
          .filter((note) => note.startBeat < endBeat && note.startBeat + note.durationBeats > startBeat)
          .map(({ pitch, startBeat: at, durationBeats }) => ({
            pitch,
            startBeat: at - startBeat,
            durationBeats,
          }))
      : [];
  if (melodyTrackId && melody.length === 0) {
    return { error: "The melody track has no notes in those bars. Nothing was generated." };
  }

  const { tempo, timeSignature, key, scale } = project;
  const sections = project.sections
    .filter((section) => section.startBar >= startBar && section.startBar < startBar + barCount)
    .map((section) => ({ bar: section.startBar - startBar, name: section.name }));
  return {
    score: writeAceMusicScore({
      tempo,
      timeSignature,
      key,
      scale,
      barCount,
      chords,
      melody,
      isSung,
      sections,
    }),
  };
}
