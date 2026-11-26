import { describe, expect, it } from "vitest";
import {
  ARRANGEMENT_CLIP_BACKGROUND_COLORS,
  resolveArrangementClipBackgroundColor,
} from "./arrangement-clip-color";

describe("resolveArrangementClipBackgroundColor", () => {
  it("uses semantic MIDI and audio defaults when no track accent is provided", () => {
    expect(resolveArrangementClipBackgroundColor("midi")).toBe(
      ARRANGEMENT_CLIP_BACKGROUND_COLORS.midi,
    );
    expect(resolveArrangementClipBackgroundColor("audio")).toBe(
      ARRANGEMENT_CLIP_BACKGROUND_COLORS.audio,
    );
  });

  it("prefers an explicit per-clip override when provided", () => {
    expect(resolveArrangementClipBackgroundColor("midi", "#ff00aa")).toBe("#ff00aa");
    expect(resolveArrangementClipBackgroundColor("audio", "#123456")).toBe("#123456");
  });

  it("uses the stable track accent when there is no clip override", () => {
    expect(
      resolveArrangementClipBackgroundColor("midi", null, "var(--track-3)"),
    ).toBe("var(--track-3)");
    expect(
      resolveArrangementClipBackgroundColor("audio", undefined, "var(--track-1)"),
    ).toBe("var(--track-1)");
  });

  it("still prefers clip override over track accent", () => {
    expect(
      resolveArrangementClipBackgroundColor("midi", "#ff00aa", "var(--track-2)"),
    ).toBe("#ff00aa");
  });
});
