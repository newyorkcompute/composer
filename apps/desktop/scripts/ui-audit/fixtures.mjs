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

/** A saved song with one clip, the loop, that plays parts of two takes of it. */
export const TAKES_PROJECT_FILE = {
  formatVersion: 19,
  project: {
    id: "takes",
    name: "Takes",
    tempo: 120,
    key: "C",
    scale: "major",
    timeSignature: { beatsPerBar: 4, beatUnit: 4 },
    lengthBars: 8,
    masterVolume: 1,
    masterInserts: [],
    masterAutomation: [],
    groups: [],
    sharedEffects: [],
    sections: [],
    selection: { trackIds: [], clipIds: [], noteIds: [], barRange: null },
    tracks: [
      {
        id: "voice",
        name: "Voice",
        kind: "audio",
        mute: false,
        solo: false,
        volume: 1,
        pan: 0,
        inserts: [],
        automation: [],
        locked: false,
        clips: [
          {
            id: "loop",
            trackId: "voice",
            name: "Loop",
            startBeat: 0,
            durationBeats: 8,
            sourceOffsetBeats: 0,
            gain: 1,
            fadeInBeats: 0,
            fadeOutBeats: 0,
            fadeInOffsetBeats: 0,
            fadeOutOffsetBeats: 0,
            fadeOutAnchorBeats: 0,
            locked: false,
            assetPath: "assets/take-1.wav",
            take: { number: 1, gain: 1, shiftBeats: 0 },
            otherTakes: [{ number: 2, gain: 1, shiftBeats: 0, assetPath: "assets/take-2.wav" }],
            takeParts: [{ number: 2, startBeat: 4, endBeat: 8 }],
          },
        ],
      },
    ],
  },
};
