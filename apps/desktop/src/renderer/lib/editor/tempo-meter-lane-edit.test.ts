import { describe, expect, it } from "vitest";

import { createDefaultMeterMap } from "@composer/desktop/shared/tempo-meter-map";
import {
  barFromLaneBeat,
  beatFromLaneClientX,
  formatTimeSignatureLabel,
  parseBpmDraft,
  parseTimeSignatureDraft,
} from "./tempo-meter-lane-edit";

describe("tempo-meter-lane-edit", () => {
  it("formats time signatures", () => {
    expect(formatTimeSignatureLabel({ beatsPerBar: 3, beatUnit: 4 })).toBe("3/4");
  });

  it("snaps lane clicks to whole beats", () => {
    expect(beatFromLaneClientX(100, 0, 24, 999)).toBe(4);
    expect(beatFromLaneClientX(101, 0, 24, 999)).toBe(4);
    expect(beatFromLaneClientX(108, 0, 24, 999)).toBe(5);
  });

  it("maps beat to bar using the meter map", () => {
    const meterMap = createDefaultMeterMap({ beatsPerBar: 4, beatUnit: 4 });
    expect(barFromLaneBeat(meterMap, 7.9)).toBe(1);
    expect(barFromLaneBeat(meterMap, 8)).toBe(2);
  });

  it("parses bpm and time signature drafts", () => {
    expect(parseBpmDraft("120.5")).toBe(120.5);
    expect(parseBpmDraft("nope")).toBeNull();
    expect(parseTimeSignatureDraft("6", "8")).toEqual({
      beatsPerBar: 6,
      beatUnit: 8,
    });
    expect(parseTimeSignatureDraft("0", "4")).toBeNull();
  });
});