import { DRUM_SAMPLE_RATE, renderDrum } from "@/lib/audio/drum-sounds";

export const CHORD_SAMPLE_RATE = 22_050;

/** Each chord held for a second, with overtones and a decay like a plucked string. */
export function renderChords(chords: number[][], detuneCents = 0): Float32Array {
  const samples = new Float32Array(chords.length * CHORD_SAMPLE_RATE);
  chords.forEach((notes, index) => {
    for (const note of notes) {
      const frequency = 440 * 2 ** ((note - 69 + detuneCents / 100) / 12);
      for (let i = 0; i < CHORD_SAMPLE_RATE; i += 1) {
        const time = i / CHORD_SAMPLE_RATE;
        for (let overtone = 1; overtone <= 5; overtone += 1) {
          samples[index * CHORD_SAMPLE_RATE + i]! +=
            (0.1 / overtone) *
            Math.exp(-2 * time) *
            Math.sin(2 * Math.PI * frequency * overtone * time);
        }
      }
    }
  });
  return samples;
}

export const major = (root: number) => [root, root + 4, root + 7];
export const minor = (root: number) => [root, root + 3, root + 7];

/** Eight seconds of kick, snare and hat, at `DRUM_SAMPLE_RATE`. */
export function drumLoop(): Float32Array {
  const loop = new Float32Array(DRUM_SAMPLE_RATE * 8);
  const mix = (sound: Float32Array, seconds: number) => {
    const start = Math.round(seconds * DRUM_SAMPLE_RATE);
    for (let i = 0; i < sound.length && start + i < loop.length; i += 1) {
      loop[start + i]! += sound[i]!;
    }
  };
  const [kick, snare, hat] = [36, 38, 42].map((pitch) => renderDrum(pitch));
  for (let beat = 0; beat < 16; beat += 1) {
    mix(beat % 2 === 0 ? kick! : snare!, beat / 2);
    mix(hat!, beat / 2 + 0.25);
  }
  return loop;
}
