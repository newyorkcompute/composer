import toneMidi from "@tonejs/midi";

import { encodeWavFromChannels } from "../../src/renderer/lib/audio/encode-wav.ts";

const SAMPLE_RATE = 44_100;
const SECONDS_PER_BEAT = 0.5;
export const HIT_LEVEL = 0.4;

/**
 * The test song is four bars at 120 BPM, Composer's default tempo.
 * Bars 1 and 2 are the loop: hits that alternate between left and right, one a beat.
 * Bars 3 and 4 are piano notes, one every other beat.
 */
export const SONG_SECONDS = 8;
export const LEFT_HITS = [0, 1, 2, 3];
export const RIGHT_HITS = [0.5, 1.5, 2.5, 3.5];
export const NOTES = [4, 5, 6, 7];

function hits(starts, frequency) {
  const samples = new Float32Array(4 * SAMPLE_RATE);
  for (const start of starts) {
    const firstFrame = start * SAMPLE_RATE;
    for (let frame = 0; frame < SECONDS_PER_BEAT * SAMPLE_RATE; frame += 1) {
      const level = HIT_LEVEL * Math.exp(-frame / 3000);
      // A cosine starts at full level, so both the start and the peak are exact.
      samples[firstFrame + frame] =
        level * Math.cos((2 * Math.PI * frequency * frame) / SAMPLE_RATE);
    }
  }
  return samples;
}

function pianoNotes() {
  const midi = new toneMidi.Midi();
  const track = midi.addTrack();
  track.name = "Keys";
  for (const time of NOTES) track.addNote({ midi: 72, time, duration: 0.25, velocity: 0.8 });
  return Buffer.from(midi.toArray());
}

export const LOOP_FILE = {
  name: "Loop.wav",
  type: "audio/wav",
  bytes: Buffer.from(
    encodeWavFromChannels({
      sampleRate: SAMPLE_RATE,
      numberOfChannels: 2,
      channelData: [hits(LEFT_HITS, 440), hits(RIGHT_HITS, 660)],
    }),
  ),
};
const TONE_MIDDLE_C = 261.63;

/** Two seconds of middle C, to play from the keys. */
export const TONE_FILE = {
  name: "Tone.wav",
  type: "audio/wav",
  bytes: Buffer.from(
    encodeWavFromChannels({
      sampleRate: SAMPLE_RATE,
      numberOfChannels: 1,
      channelData: [
        Float32Array.from(
          { length: 2 * SAMPLE_RATE },
          (_, frame) => 0.4 * Math.sin((2 * Math.PI * TONE_MIDDLE_C * frame) / SAMPLE_RATE),
        ),
      ],
    }),
  ),
};
export const KEYS_FILE = { name: "Keys.mid", type: "audio/midi", bytes: pianoNotes() };
