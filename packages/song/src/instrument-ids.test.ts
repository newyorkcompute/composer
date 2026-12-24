import { describe, expect, it } from "vitest";
import {
  defaultInstrumentIdForTrackName,
  INSTRUMENT_IDS,
  isInstrumentId,
} from "./instrument-ids";

describe("isInstrumentId", () => {
  it("accepts known instrument ids", () => {
    for (const id of INSTRUMENT_IDS) {
      expect(isInstrumentId(id)).toBe(true);
    }
  });

  it("rejects unknown strings", () => {
    expect(isInstrumentId("not-an-instrument")).toBe(false);
    expect(isInstrumentId("")).toBe(false);
  });
});

describe("defaultInstrumentIdForTrackName", () => {
  it("maps common track names to sensible defaults", () => {
    expect(defaultInstrumentIdForTrackName("Drums")).toBe("drum-kit");
    expect(defaultInstrumentIdForTrackName("Sub Bass")).toBe("sub-bass");
    expect(defaultInstrumentIdForTrackName("Warm Pad")).toBe("warm-pad");
    expect(defaultInstrumentIdForTrackName("Lead Synth")).toBe("square-lead");
    expect(defaultInstrumentIdForTrackName("Hook Melody")).toBe("square-lead");
    expect(defaultInstrumentIdForTrackName("Arp Sequence")).toBe("arp-pluck");
    expect(defaultInstrumentIdForTrackName("Piano Keys")).toBe("piano");
  });

  it("falls back to basic synth for generic names", () => {
    expect(defaultInstrumentIdForTrackName("FX")).toBe("basic-synth");
  });
});
