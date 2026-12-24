import { Midi } from "@tonejs/midi";
import { describe, expect, it } from "vitest";
import { MAX_NOTES_PER_CLIP } from "@composer/desktop/shared/project-file";
import { DEMO_PROJECT } from "@/lib/project";
import { MidiImportError, readMidiFile } from "./import";

const PPQ = 480;

function createMidi(build: (midi: Midi) => void): Uint8Array {
  const midi = new Midi();
  midi.header.setTempo(120);
  build(midi);
  return midi.toArray();
}

const PROJECT = { ...DEMO_PROJECT, tempo: 120 };
const read = (data: Uint8Array, startBeat = 0) => readMidiFile(data, PROJECT, startBeat);

/** A file with one track, from its raw events, for shapes the library never writes. */
function rawMidi(events: number[], { format = 0, division = [0x01, 0xe0] } = {}): Uint8Array {
  const body = [...events, 0, 0xff, 0x2f, 0];
  return Uint8Array.from([
    ...[0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, format, 0, 1, ...division],
    ...[0x4d, 0x54, 0x72, 0x6b, 0, 0, body.length >> 8, body.length & 0xff, ...body],
  ]);
}
const trackName = (name: string) => [0, 0xff, 0x03, name.length, ...Buffer.from(name)];
const note = (channel: number, pitch: number) => [
  ...[0, 0x90 | channel, pitch, 100],
  ...[96, 0x80 | channel, pitch, 0],
];

describe("readMidiFile", () => {
  it("reads every track with notes, and which one is drums", () => {
    const data = createMidi((midi) => {
      midi.addTrack().name = "No notes";
      const bass = midi.addTrack();
      bass.name = "Bass";
      bass.instrument.number = 33;
      bass.addNote({ midi: 40, ticks: PPQ, durationTicks: PPQ / 2, velocity: 1 });
      const drums = midi.addTrack();
      drums.name = "Kit";
      drums.channel = 9;
      drums.addNote({ midi: 36, ticks: 6 * PPQ, durationTicks: 1 });
    });

    expect(read(data, 16)).toEqual({
      parts: [
        {
          name: "Bass",
          isDrums: false,
          program: 33,
          notes: [
            { id: expect.any(String), pitch: 40, startBeat: 17, durationBeats: 0.5, velocity: 127 },
          ],
          durationBeats: 4,
        },
        expect.objectContaining({ name: "Kit", isDrums: true, durationBeats: 6.0625 }),
      ],
      tempo: 120,
      timeSignature: { beatsPerBar: 4, beatUnit: 4 },
      caveats: [],
    });
  });

  it("splits a whole band in one file track, and names each part by its sound", () => {
    const data = rawMidi([
      ...trackName("My song"),
      ...[0, 0xc0, 4, 0, 0xc1, 33],
      ...[...note(0, 60), ...note(1, 40), ...note(9, 36)],
    ]);
    expect(read(data).parts.map(({ name, isDrums }) => [name, isDrums])).toEqual([
      ["Electric piano 1", false],
      ["Electric bass (finger)", false],
      ["Drums", true],
    ]);
  });

  it("keeps a track's name when its volume is set before its sound", () => {
    const data = rawMidi([...trackName("Strings"), 0, 0xb0, 7, 100, 0, 0xc0, 48, ...note(0, 60)]);
    expect(read(data).parts).toMatchObject([{ name: "Strings", program: 48 }]);
  });

  it("keeps notes on the beat through tempo changes, and says what was lost", () => {
    const data = createMidi((midi) => {
      midi.header.tempos = [
        { bpm: 92, ticks: 0 },
        { bpm: 140, ticks: 4 * PPQ },
      ];
      midi.header.timeSignatures = [
        { ticks: 0, timeSignature: [3, 4] },
        { ticks: 6 * PPQ, timeSignature: [4, 4] },
      ];
      const track = midi.addTrack();
      track.addNote({ midi: 60, ticks: 8 * PPQ, durationTicks: PPQ });
      track.addCC({ number: 64, ticks: 0, value: 1 });
      track.addCC({ number: 10, ticks: 0, value: 0.5 });
      track.addCC({ number: 1, ticks: 0, value: 0.5 });
      track.addPitchBend({ ticks: 0, value: 1 });
    });

    const { parts, caveats } = read(data);
    expect(parts[0]?.notes[0]).toMatchObject({ startBeat: 8, durationBeats: 1 });
    expect(caveats).toEqual([
      "was imported without its tempo changes, time signature changes, sustain pedal, pitch bend, pan and mod wheel.",
      "was written at 92 BPM and plays at your project's 120 BPM.",
      "is in 3/4 and your project is in 4/4, so the bar lines don't match.",
    ]);
  });

  it("leaves a tempo that Composer can't play, and says so", () => {
    const data = createMidi((midi) => {
      midi.header.setTempo(400);
      midi.addTrack().addNote({ midi: 60, ticks: 0, durationTicks: PPQ });
    });
    expect(readMidiFile(data, { ...PROJECT, tracks: [] }, 0)).toMatchObject({
      tempo: 120,
      caveats: ["was written at 400 BPM and plays at your project's 120 BPM."],
    });
  });

  it("takes a waltz into an empty project as a waltz", () => {
    const data = createMidi((midi) => {
      midi.header.timeSignatures = [{ ticks: 0, timeSignature: [3, 4] }];
      midi.addTrack().addNote({ midi: 60, ticks: 0, durationTicks: PPQ });
    });
    expect(readMidiFile(data, { ...PROJECT, tracks: [] }, 0)).toMatchObject({
      timeSignature: { beatsPerBar: 3, beatUnit: 4 },
      caveats: [],
    });
  });

  it("does not mention controls that are only reset to zero", () => {
    const data = createMidi((midi) => {
      const track = midi.addTrack();
      track.addNote({ midi: 60, ticks: 0, durationTicks: PPQ });
      track.addCC({ number: 64, ticks: 0, value: 0 });
      track.addPitchBend({ ticks: 0, value: 0 });
    });
    expect(read(data).caveats).toEqual([]);
  });

  it("keeps as many notes as a saved project can hold, and says so", () => {
    const data = createMidi((midi) => {
      const track = midi.addTrack();
      track.notes = Array.from({ length: MAX_NOTES_PER_CLIP + 1 }, (_, index) => {
        const source = midi.addTrack().addNote({ midi: 60, ticks: index, durationTicks: 1 });
        midi.tracks.pop();
        return source.notes[0]!;
      });
    });
    const { parts, caveats } = read(data);
    expect(parts[0]?.notes).toHaveLength(MAX_NOTES_PER_CLIP);
    expect(caveats).toEqual([
      "has too many notes, so only the first 10,000 of each track were kept.",
    ]);
  });

  it("refuses files without notes or without beats", () => {
    expect(() => read(createMidi(() => {}))).toThrow(MidiImportError);
    expect(() => read(rawMidi(note(0, 60), { division: [0xe7, 0x28] }))).toThrow(/video frames/);
  });
});
