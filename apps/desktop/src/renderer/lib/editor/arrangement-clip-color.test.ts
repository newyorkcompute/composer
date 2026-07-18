import { describe, expect, it } from "vitest";
import {
  ARRANGEMENT_CLIP_BACKGROUND_COLORS,
  resolveArrangementClipBackgroundColor,
} from "./arrangement-clip-color";

describe("resolveArrangementClipBackgroundColor", () => {
  it("uses semantic MIDI and audio defaults regardless of track index", () => {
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
});
