import { describe, expect, it } from "vitest";
import { resolveClipDragFlushClient } from "./clip-drag-flush";

describe("resolveClipDragFlushClient", () => {
  it("prefers pointer-up coordinates over pending rAF input", () => {
    expect(
      resolveClipDragFlushClient(220, 140, { clientX: 180, clientY: 120 }, 160, 100),
    ).toEqual({ clientX: 220, clientY: 140 });
  });

  it("falls back to pending rAF coordinates when pointer-up coords are absent", () => {
    expect(
      resolveClipDragFlushClient(undefined, undefined, { clientX: 180, clientY: 120 }, 160, 100),
    ).toEqual({ clientX: 180, clientY: 120 });
  });

  it("falls back to last known drag coordinates", () => {
    expect(resolveClipDragFlushClient(undefined, undefined, null, 160, 100)).toEqual({
      clientX: 160,
      clientY: 100,
    });
  });
});
