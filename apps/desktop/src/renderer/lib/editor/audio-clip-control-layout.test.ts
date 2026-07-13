import { describe, expect, it } from "vitest";
import {
  AUDIO_FADE_HANDLE_EDGE_INSET_PX,
  AUDIO_FADE_HANDLE_SIZE_PX,
  audioFadeInHandleLeftPx,
  audioFadeOutHandleRightPx,
} from "./audio-clip-control-layout";

describe("audio-clip-control-layout", () => {
  const clipWidthPx = 120;

  it("keeps zero-fade handles inset from clip edges", () => {
    expect(audioFadeInHandleLeftPx(0, 8, clipWidthPx)).toBe(
      AUDIO_FADE_HANDLE_EDGE_INSET_PX,
    );
    expect(audioFadeOutHandleRightPx(0, 8, clipWidthPx)).toBe(
      AUDIO_FADE_HANDLE_EDGE_INSET_PX,
    );
  });

  it("centers fade handles on their beat positions when away from edges", () => {
    expect(audioFadeInHandleLeftPx(4, 8, clipWidthPx)).toBe(
      clipWidthPx / 2 - AUDIO_FADE_HANDLE_SIZE_PX / 2,
    );
    expect(audioFadeOutHandleRightPx(4, 8, clipWidthPx)).toBe(
      clipWidthPx / 2 - AUDIO_FADE_HANDLE_SIZE_PX / 2,
    );
  });

  it("clamps fade handles inside narrow clips", () => {
    const narrowWidth = 20;
    const maxOffset = narrowWidth - AUDIO_FADE_HANDLE_SIZE_PX;
    expect(audioFadeInHandleLeftPx(8, 8, narrowWidth)).toBe(maxOffset);
    expect(audioFadeOutHandleRightPx(8, 8, narrowWidth)).toBe(maxOffset);
  });

  it("separates zero-fade handles from trim edge targets", () => {
    const fadeInLeft = audioFadeInHandleLeftPx(0, 8, clipWidthPx);
    const fadeOutRight = audioFadeOutHandleRightPx(0, 8, clipWidthPx);
    expect(fadeInLeft).toBeGreaterThanOrEqual(AUDIO_FADE_HANDLE_EDGE_INSET_PX);
    expect(fadeOutRight).toBeGreaterThanOrEqual(AUDIO_FADE_HANDLE_EDGE_INSET_PX);
    expect(fadeInLeft + AUDIO_FADE_HANDLE_SIZE_PX).toBeLessThan(clipWidthPx / 2);
    expect(fadeOutRight + AUDIO_FADE_HANDLE_SIZE_PX).toBeLessThan(clipWidthPx / 2);
  });
});
