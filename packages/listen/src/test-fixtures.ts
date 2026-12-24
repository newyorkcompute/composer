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
