import toneMidi from "@tonejs/midi";

import { encodeWavFromChannels } from "../../src/renderer/lib/audio/encode-wav.ts";

const SAMPLE_RATE = 22_050;

/** Four bars of eighth notes, loud to soft, on one track named Keys. */
function midiSong() {
  const midi = new toneMidi.Midi();
  const track = midi.addTrack();
  track.name = "Keys";
  for (let step = 0; step < 16; step += 1) {
    track.addNote({
      midi: 60 + [0, 4, 7, 11][step % 4],
      time: step / 2,
      duration: 0.45,
      // Softer notes are drawn fainter.
      velocity: [1, 0.7, 0.45, 0.2][step % 4],
    });
  }
  return Buffer.from(midi.toArray());
}

/** Four seconds of decaying tone, one hit every half second. */
function wavLoop() {
  const samples = Float32Array.from({ length: SAMPLE_RATE * 4 }, (_, frame) => {
    const sinceHit = frame % (SAMPLE_RATE / 2);
    const level = 0.366 * Math.exp(-sinceHit / 3000);
    return Math.sin((2 * Math.PI * 440 * frame) / SAMPLE_RATE) * level;
  });
  return Buffer.from(
    encodeWavFromChannels({
      sampleRate: SAMPLE_RATE,
      numberOfChannels: 1,
      channelData: [samples],
    }),
  );
}

export const SONG_FILE = { name: "Keys.mid", type: "audio/midi", bytes: midiSong() };
export const LOOP_FILE = { name: "Loop.wav", type: "audio/wav", bytes: wavLoop() };
