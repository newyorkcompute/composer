import { describe, expect, it } from "vitest";
import {
  resolveReferenceConditioningBarRange,
  resolveReferenceConditioningClipId,
} from "@/lib/music/reference-conditioning-target-resolution";

describe("reference conditioning target resolution", () => {
  const boundTarget = {
    clipId: "clip-bound",
    trackId: "trk-bound",
    barRange: { startBar: 2, endBar: 3 },
  };

  it("prefers explicit clipId over bound target and selection", () => {
    expect(
      resolveReferenceConditioningClipId({
        explicitClipId: "clip-explicit",
        boundTarget,
        selectedClipIds: ["clip-selection"],
      }),
    ).toBe("clip-explicit");
  });

  it("uses bound clip when explicit clipId is omitted", () => {
    expect(
      resolveReferenceConditioningClipId({
        boundTarget,
        selectedClipIds: ["clip-selection"],
      }),
    ).toBe("clip-bound");
  });

  it("prefers explicit barRange over bound target and selection", () => {
    expect(
      resolveReferenceConditioningBarRange({
        explicitBarRange: { startBar: 8, endBar: 10 },
        boundTarget,
        referenceClipId: "clip-bound",
        selectionBarRange: { startBar: 4, endBar: 6 },
        fallbackBarRange: { startBar: 0, endBar: 4 },
      }),
    ).toEqual({ startBar: 8, endBar: 10 });
  });

  it("uses bound bar range when explicit barRange is omitted", () => {
    expect(
      resolveReferenceConditioningBarRange({
        boundTarget,
        referenceClipId: "clip-bound",
        selectionBarRange: { startBar: 4, endBar: 6 },
        fallbackBarRange: { startBar: 0, endBar: 4 },
      }),
    ).toEqual({ startBar: 2, endBar: 3 });
  });

  it("ignores bound bar range when it targets a different clip", () => {
    expect(
      resolveReferenceConditioningBarRange({
        boundTarget,
        referenceClipId: "clip-other",
        selectionBarRange: { startBar: 4, endBar: 6 },
        fallbackBarRange: { startBar: 0, endBar: 4 },
      }),
    ).toEqual({ startBar: 4, endBar: 6 });
  });
});
