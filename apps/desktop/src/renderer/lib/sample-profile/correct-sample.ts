import type { AudioClip } from "@composer/song";
import { transposeNoteName } from "@composer/song/music-theory";
import {
  correctChord,
  type ChordName,
  type ProfileKey,
  type SampleProfile,
} from "@composer/song/sample-profile";
import { fileStretch } from "@/lib/audio/clip-file-time";

/** What the user says about a clip as they hear it in the song. */
export type SampleCorrection =
  | { type: "tempo"; bpm: number }
  | { type: "key"; root: ProfileKey["root"]; scale: ProfileKey["scale"] }
  /** Null for no chord. Beats are the song's. */
  | {
      type: "chord";
      startBeat: number;
      endBeat: number;
      chord: ChordName | null;
    };

/** The profile with a correction, or null when it is about bars the clip does not play. */
export function correctSample(
  profile: SampleProfile,
  clip: AudioClip,
  tempoBpm: number,
  correction: SampleCorrection,
): SampleProfile | null {
  // The profile is of the file as recorded, and the clip can play it higher or lower.
  const asRecorded = (root: ChordName["root"]) =>
    transposeNoteName(root, -(clip.pitchSemitones ?? 0));
  switch (correction.type) {
    case "tempo":
      return {
        ...profile,
        tempo: { bpm: correction.bpm, confidence: 1, byHand: true },
      };
    case "key": {
      const { root, scale } = correction;
      return {
        ...profile,
        key: { root: asRecorded(root), scale, confidence: 1, byHand: true },
      };
    }
    case "chord": {
      const { startBeat, endBeat, chord } = correction;
      const stretch = fileStretch(clip, tempoBpm, startBeat, endBeat);
      if (!stretch) return null;
      return correctChord(profile, stretch, chord && { ...chord, root: asRecorded(chord.root) });
    }
  }
}
