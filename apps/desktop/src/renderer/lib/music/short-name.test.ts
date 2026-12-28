import { describe, expect, it } from "vitest";

import { MAX_SHORT_NAME_LENGTH, shortName } from "./short-name";

describe("shortName", () => {
  it.each([
    ["Upright bass", "Upright bass"],
    ["  synth   bass ", "Synth bass"],
    ["Lo-fi electric piano", "Lo-fi electric piano"],
    ["a warm, round, syncopated analog bassline", "Warm, round, syncopated"],
    ["Dusty drums. Swung hats and a soft kick", "Dusty drums"],
    ["808 at 1.5x", "808 at 1.5x"],
    ["Soft felt piano chords with a slow swell", "Soft felt piano chords"],
    ["Mellow pads in the style of old films", "Mellow pads in the style"],
  ])("turns %j into %j", (text, name) => {
    expect(shortName(text)).toBe(name);
  });

  it("cuts a single long word, without splitting an emoji", () => {
    expect([...shortName("🎹".repeat(40))]).toEqual(
      Array.from({ length: MAX_SHORT_NAME_LENGTH }, () => "🎹"),
    );
  });

  it("gives nothing for blank text", () => {
    expect(shortName("  ")).toBe("");
  });
});
