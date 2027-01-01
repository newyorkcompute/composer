import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("tone", () => ({ connect: vi.fn() }));
vi.mock("./piano-samples", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./piano-samples")>()),
  pianoLayers: () => piano.layers,
}));

import { INSTRUMENT_IDS, isDrumKitId } from "@composer/song/instruments";
import { MAX_NOTES_PER_TRACK, NotePlayer, type PitchedInstrumentId } from "./note-player";

const piano: { layers: unknown[] | null } = { layers: null };

type FakeSource = {
  buffer?: unknown;
  start: ReturnType<typeof vi.fn>;
  stop: ReturnType<typeof vi.fn>;
  onended?: () => void;
};

function fakeContext() {
  const sources: FakeSource[] = [];
  const filterStarts: number[] = [];
  const param = () => ({
    value: 0,
    cancelScheduledValues: vi.fn(),
    setValueAtTime: vi.fn(),
    linearRampToValueAtTime: vi.fn(),
    setTargetAtTime: vi.fn(),
  });
  const node = () => ({ connect: vi.fn(), disconnect: vi.fn() });
  const source = () => {
    const created = {
      ...node(),
      frequency: param(),
      detune: param(),
      playbackRate: param(),
      start: vi.fn(),
      stop: vi.fn(),
    };
    sources.push(created);
    return created;
  };
  const context = {
    currentTime: 10,
    createGain: () => ({ ...node(), gain: param() }),
    createOscillator: source,
    createBufferSource: source,
    createBiquadFilter: () => {
      const frequency = param();
      frequency.setValueAtTime.mockImplementation((value: number) => filterStarts.push(value));
      return { ...node(), frequency, Q: param() };
    },
  };
  return { context, sources, filterStarts };
}

describe("NotePlayer", () => {
  let fake: ReturnType<typeof fakeContext>;
  const player = (id: PitchedInstrumentId) => new NotePlayer(id, { context: fake.context } as never);

  beforeEach(() => {
    fake = fakeContext();
    piano.layers = ["soft", "medium", "loud", "hard"];
  });

  it("releases overlapping notes at one pitch oldest first", () => {
    const keys = player("piano");
    keys.noteOn(60, 1, 0.8);
    keys.noteOn(60, 2, 0.8);
    keys.noteOff(60, 3);

    expect(fake.sources.map((source) => source.stop.mock.calls.length)).toEqual([1, 0]);
    expect(fake.sources[0]!.stop.mock.calls[0]![0]).toBeGreaterThan(3);
  });

  it("plays a harder piano recording for a harder touch", () => {
    const keys = player("piano");
    keys.noteOn(60, 0, 0.2);
    keys.noteOn(60, 0, 1);
    expect(fake.sources.map((source) => source.buffer)).toEqual(["soft", "hard"]);
  });

  it("stays silent, without failing, until the piano is loaded", () => {
    piano.layers = null;
    const keys = player("piano");
    keys.noteOn(60, 0, 1);
    keys.noteOff(60, 1);
    expect(fake.sources).toHaveLength(0);
  });

  it("opens a synth's filter further for a harder touch", () => {
    const bass = player("sub-bass");
    bass.noteOn(40, 0, 0.3);
    bass.noteOn(40, 0, 1);
    expect(fake.filterStarts[1]).toBeGreaterThan(fake.filterStarts[0]! * 1.5);
  });

  it("silences sounding and upcoming notes on stop, once", () => {
    const keys = player("piano");
    keys.noteOn(60, 9, 1);
    keys.noteOn(64, 10.05, 1);
    keys.stop();
    keys.stop();
    for (const source of fake.sources) expect(source.stop).toHaveBeenCalledOnce();
  });

  it("drops the oldest note when too many sound at once", () => {
    const keys = player("piano");
    for (let index = 0; index <= MAX_NOTES_PER_TRACK; index += 1) keys.noteOn(60, index, 1);
    expect(fake.sources.filter((source) => source.stop.mock.calls.length > 0)).toEqual([
      fake.sources[0],
    ]);
  });

  it("forgets a note that ended by itself", () => {
    const keys = player("piano");
    keys.noteOn(60, 9, 1);
    fake.sources[0]!.onended!();
    keys.stop();
    expect(fake.sources[0]!.stop).not.toHaveBeenCalled();
  });

  it.each(INSTRUMENT_IDS.filter((id) => !isDrumKitId(id)))("starts and stops every part of %s", (id) => {
    const instrument = player(id);
    instrument.noteOn(60, 0, 1);
    instrument.noteOff(60, 1);
    expect(fake.sources.length).toBeGreaterThan(0);
    for (const source of fake.sources) {
      expect(source.start).toHaveBeenCalledOnce();
      expect(source.stop).toHaveBeenCalledOnce();
    }
  });
});
