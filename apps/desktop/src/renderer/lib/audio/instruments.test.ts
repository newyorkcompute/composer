import { describe, expect, it } from "vitest";
import {
  defaultInstrumentIdForTrackName,
  getInstrument,
  instrumentIdForMidiFileTrack,
  INSTRUMENT_IDS,
  INSTRUMENTS,
  INSTRUMENTS_BY_ID,
  isInstrumentId,
  POLY_SYNTH_MAX_POLYPHONY,
} from "./instruments";

describe("instruments catalog", () => {
  it("defines every instrument id with a valid gmProgram", () => {
    expect(INSTRUMENTS.length).toBe(INSTRUMENT_IDS.length);
    for (const id of INSTRUMENT_IDS) {
      const definition = INSTRUMENTS_BY_ID.get(id);
      expect(definition, `missing definition for ${id}`).toBeDefined();
      expect(definition!.id).toBe(id);
      expect(definition!.gmProgram).toBeGreaterThanOrEqual(0);
      expect(definition!.gmProgram).toBeLessThanOrEqual(127);
    }
  });

  it("validates instrument ids", () => {
    expect(isInstrumentId("drum-kit")).toBe(true);
    expect(isInstrumentId("not-an-instrument")).toBe(false);
  });

  it("returns instrument definitions by id", () => {
    expect(getInstrument("sub-bass").category).toBe("bass");
    expect(getInstrument("drum-kit").isDrumKit).toBe(true);
  });

  it("keeps PolySynth max polyphony in a sane range", () => {
    expect(POLY_SYNTH_MAX_POLYPHONY).toBeGreaterThanOrEqual(8);
    expect(POLY_SYNTH_MAX_POLYPHONY).toBeLessThanOrEqual(64);
  });
});

describe("defaultInstrumentIdForTrackName", () => {
  it("maps track names using legacy heuristics", () => {
    expect(defaultInstrumentIdForTrackName("Drums")).toBe("drum-kit");
    expect(defaultInstrumentIdForTrackName("Sub Bass")).toBe("sub-bass");
    expect(defaultInstrumentIdForTrackName("Chord Stabs")).toBe("warm-pad");
    expect(defaultInstrumentIdForTrackName("Warm Pad")).toBe("warm-pad");
    expect(defaultInstrumentIdForTrackName("Lead Synth")).toBe("square-lead");
    expect(defaultInstrumentIdForTrackName("Main Melody")).toBe("square-lead");
    expect(defaultInstrumentIdForTrackName("Vocal Hook")).toBe("square-lead");
    expect(defaultInstrumentIdForTrackName("Arp Layer")).toBe("arp-pluck");
    expect(defaultInstrumentIdForTrackName("Grand Piano")).toBe("piano");
    expect(defaultInstrumentIdForTrackName("Keys")).toBe("piano");
    expect(defaultInstrumentIdForTrackName("FX")).toBe("basic-synth");
  });
});

describe("instrumentIdForMidiFileTrack", () => {
  const pick = (name: string, program = 0, isDrums = false) =>
    instrumentIdForMidiFileTrack({ name, program, isDrums });

  it("uses the drum kit for drums, whatever they are called", () => {
    expect(pick("Lead", 25, true)).toBe("drum-kit");
  });

  it("follows the file's sound, then the name, then falls back to piano", () => {
    expect(pick("Drums", 39)).toBe("reese-bass");
    expect(pick("Track 1", 25)).toBe("pluck");
    expect(pick("Track 1", 127)).toBe("basic-synth");
    expect(pick("Drums")).toBe("drum-kit");
    expect(pick("Track 1")).toBe("piano");
  });
});
