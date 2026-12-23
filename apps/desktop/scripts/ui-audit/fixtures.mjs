import toneMidi from "@tonejs/midi";

const SAMPLE_RATE = 22_050;
const WAV_HEADER_BYTES = 44;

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
  const frames = SAMPLE_RATE * 4;
  const wav = Buffer.alloc(WAV_HEADER_BYTES + frames * 2);
  wav.write("RIFF", 0);
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(SAMPLE_RATE, 24);
  wav.writeUInt32LE(SAMPLE_RATE * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(frames * 2, 40);
  for (let frame = 0; frame < frames; frame += 1) {
    const sinceHit = frame % (SAMPLE_RATE / 2);
    const level = 12_000 * Math.exp(-sinceHit / 3000);
    const sample = Math.sin((2 * Math.PI * 440 * frame) / SAMPLE_RATE) * level;
    wav.writeInt16LE(Math.round(sample), WAV_HEADER_BYTES + frame * 2);
  }
  return wav;
}

export const SONG_FILE = { name: "Keys.mid", type: "audio/midi", bytes: midiSong() };
export const LOOP_FILE = { name: "Loop.wav", type: "audio/wav", bytes: wavLoop() };
