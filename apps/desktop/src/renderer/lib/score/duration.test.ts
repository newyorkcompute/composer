import { describe, expect, it } from "vitest";
import {
  beatsToMusicXmlDuration,
  divisionsForBeatUnit,
  durationToMusicXmlType,
  durationToVexFlowType,
  musicXmlDurationToBeats,
  quantizeDurationBeats,
} from "./duration";

describe("duration", () => {
  it("quantizes to standard types in 4/4-style beat units", () => {
    expect(quantizeDurationBeats(1, 4)).toMatchObject({ type: "quarter", dots: 0 });
    expect(quantizeDurationBeats(0.5, 4)).toMatchObject({ type: "eighth", dots: 0 });
    expect(quantizeDurationBeats(1.5, 4)).toMatchObject({ type: "quarter", dots: 1 });
  });

  it("maps to VexFlow and MusicXML type strings", () => {
    expect(durationToVexFlowType("quarter", 1)).toBe("qd");
    expect(durationToMusicXmlType("eighth")).toBe("eighth");
  });

  it("converts divisions for beat unit", () => {
    expect(divisionsForBeatUnit(4)).toBe(8);
  });

  it("round-trips beats through MusicXML divisions", () => {
    const divisions = divisionsForBeatUnit(4);
    const d = beatsToMusicXmlDuration(0.5, 4, divisions);
    expect(musicXmlDurationToBeats(d, divisions, 4)).toBeCloseTo(0.5, 5);
  });
});