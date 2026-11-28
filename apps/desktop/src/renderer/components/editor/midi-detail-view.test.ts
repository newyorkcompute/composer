import { describe, expect, it } from "vitest";
import { parseMidiDetailView } from "./midi-detail-view";

describe("parseMidiDetailView", () => {
  it("accepts score", () => {
    expect(parseMidiDetailView("score")).toBe("score");
  });

  it("defaults unknown values to piano-roll", () => {
    expect(parseMidiDetailView(null)).toBe("piano-roll");
    expect(parseMidiDetailView("")).toBe("piano-roll");
    expect(parseMidiDetailView("arrangement")).toBe("piano-roll");
  });
});
