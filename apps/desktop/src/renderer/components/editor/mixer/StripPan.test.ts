import { describe, expect, it } from "vitest";
import { formatStripPan, parseStripPan } from "./StripPan";

describe("strip pan text", () => {
  it.each([
    [0, "C"],
    [-0.22, "22L"],
    [0.38, "38R"],
    [1, "100R"],
  ])("writes %f as %s and reads it back", (pan, text) => {
    expect(formatStripPan(pan)).toBe(text);
    expect(parseStripPan(text)).toBe(pan);
  });

  it("reads other ways to write it", () => {
    expect(parseStripPan("center")).toBe(0);
    expect(parseStripPan("38 right")).toBe(0.38);
    expect(parseStripPan("-22")).toBe(-0.22);
  });

  it.each(["loud", "cancel", "38 rabbits", "22x"])("leaves the pan alone for %s", (text) => {
    expect(parseStripPan(text)).toBeNull();
  });
});
