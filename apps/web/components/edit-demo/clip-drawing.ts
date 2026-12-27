import { SONG_STEPS, type Clip, type TrackId } from "./song";

/** Where the lowest and the highest note of a track are drawn, and how thick, in percent of its height. */
const NOTE_LAYOUT = {
  bass: { low: 21, high: 46, thickness: 9 },
  drums: { low: 0, high: 2, thickness: 13 },
  chords: { low: 46, high: 76, thickness: 5 },
};

const PEAKS_PER_STEP = 5;

/** A made-up recording: a loud pluck on every eighth note that fades out. */
const GUITAR_WAVEFORM = Array.from({ length: SONG_STEPS * PEAKS_PER_STEP }, (_, index) => {
  const fade = 1 - (index % PEAKS_PER_STEP) / PEAKS_PER_STEP;
  // Whole numbers only, so that the server and every browser draw the same.
  const wobble = ((index * index * 31 + index * 17) % 97) / 97;
  const height = 5 + 72 * (0.25 + 0.75 * fade * fade) * (0.45 + 0.55 * wobble);
  const x = (index / PEAKS_PER_STEP).toFixed(1);
  return `M${x} ${(50 - height / 2).toFixed(1)}h.12v${height.toFixed(1)}h-.12z`;
}).join("");

/** What is on a clip, as an SVG path that is one unit wide per eighth note and 100 high. */
export function clipPath(track: TrackId, clip: Clip): string {
  if (track === "guitar") return GUITAR_WAVEFORM;
  const { low, high, thickness } = NOTE_LAYOUT[track];
  return clip.notes
    .map((note) => {
      const x = (note.start + 0.12).toFixed(2);
      const y = (82 - ((note.pitch - low) / (high - low)) * 64).toFixed(1);
      const width = (note.length - 0.12).toFixed(2);
      return `M${x} ${y}h${width}v${thickness}h-${width}z`;
    })
    .join("");
}
