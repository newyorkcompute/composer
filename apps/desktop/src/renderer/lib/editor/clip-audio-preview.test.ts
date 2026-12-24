import { describe, expect, it, vi } from "vitest";
import type { AudioClip } from "@composer/song";
import { DEFAULT_AUDIO_CLIP_FIELDS } from "@composer/song/types";
import {
  AUDIO_CLIP_PREVIEW_ACTIVE_ATTR,
  AUDIO_CLIP_PREVIEW_DURATION_VAR,
  AUDIO_CLIP_PREVIEW_FADE_IN_VAR,
  AUDIO_CLIP_PREVIEW_SOURCE_OFFSET_VAR,
  clearAudioClipPreview,
  paintAudioClipPreview,
  readAudioClipPreviewOverrides,
  subscribeAudioClipPreview,
} from "./clip-audio-preview";

const audioClip: AudioClip = {
  id: "clip-audio",
  trackId: "trk-audio",
  name: "Audio",
  startBeat: 4,
  durationBeats: 8,
  assetPath: "assets/audio/hook.wav",
  locked: false,
  ...DEFAULT_AUDIO_CLIP_FIELDS,
  fadeInBeats: 1,
  fadeOutBeats: 2,
  sourceOffsetBeats: 0.5,
};

function createMockElement(): HTMLElement {
  const style = new Map<string, string>();
  const classes = new Set<string>();
  const attributes = new Map<string, string>();
  const children: HTMLElement[] = [];

  const fadeInHandle = {
    style: {
      setProperty(prop: string, value: string) {
        style.set(prop, value);
      },
      getPropertyValue(prop: string) {
        return style.get(prop) ?? "";
      },
      removeProperty() {},
    },
  } as unknown as HTMLElement;

  const fadeOutHandle = {
    style: {
      setProperty(prop: string, value: string) {
        style.set(prop, value);
      },
      getPropertyValue(prop: string) {
        return style.get(prop) ?? "";
      },
      removeProperty() {},
    },
  } as unknown as HTMLElement;

  const element = {
    dataset: {
      clipId: "clip-audio",
    },
    style: {
      get left() {
        return style.get("left") ?? "";
      },
      set left(value: string) {
        style.set("left", value);
      },
      get width() {
        return style.get("width") ?? "";
      },
      set width(value: string) {
        style.set("width", value);
      },
      setProperty(prop: string, value: string) {
        style.set(prop, value);
      },
      getPropertyValue(prop: string) {
        return style.get(prop) ?? "";
      },
      removeProperty(prop: string) {
        style.delete(prop);
      },
    },
    classList: {
      add(cls: string) {
        classes.add(cls);
      },
      remove(cls: string) {
        classes.delete(cls);
      },
      contains(cls: string) {
        return classes.has(cls);
      },
    },
    setAttribute(name: string, value: string) {
      attributes.set(name, value);
    },
    removeAttribute(name: string) {
      attributes.delete(name);
    },
    hasAttribute(name: string) {
      return attributes.has(name);
    },
    getAttribute(name: string) {
      return attributes.get(name) ?? null;
    },
    querySelector(selector: string) {
      if (selector === '[data-clip-action="fade-in"]') return fadeInHandle;
      if (selector === '[data-clip-action="fade-out"]') return fadeOutHandle;
      return null;
    },
    children,
  } as unknown as HTMLElement;

  return element;
}

describe("paintAudioClipPreview", () => {
  it("updates trim geometry, fade handles, and preview vars", () => {
    const element = createMockElement();
    const baseline = audioClip;
    const preview: AudioClip = {
      ...audioClip,
      startBeat: 6,
      durationBeats: 6,
      sourceOffsetBeats: 2.5,
      fadeInBeats: 0.5,
      fadeOutBeats: 1.5,
    };

    paintAudioClipPreview(element, preview, baseline, 24, "trim-start");

    expect(element.style.getPropertyValue("--clip-left")).toContain("144px");
    expect(element.style.getPropertyValue("--clip-width")).toContain("144px");
    expect(element.hasAttribute(AUDIO_CLIP_PREVIEW_ACTIVE_ATTR)).toBe(true);
    expect(element.style.getPropertyValue(AUDIO_CLIP_PREVIEW_SOURCE_OFFSET_VAR)).toBe("2.5");
    expect(element.style.getPropertyValue(AUDIO_CLIP_PREVIEW_DURATION_VAR)).toBe("6");
    expect(element.style.getPropertyValue(AUDIO_CLIP_PREVIEW_FADE_IN_VAR)).toBe("0.5");
    expect(element.classList.contains("is-dragging")).toBe(true);
    expect(
      (element.querySelector('[data-clip-action="fade-in"]') as HTMLElement).style.getPropertyValue(
        "--fade-in-left",
      ),
    ).toContain("px");
  });

  it("keeps clip geometry for trim-end", () => {
    const element = createMockElement();
    const preview: AudioClip = {
      ...audioClip,
      durationBeats: 5,
    };

    paintAudioClipPreview(element, preview, audioClip, 24, "trim-end");

    expect(element.style.getPropertyValue("--clip-left")).toContain("96px");
    expect(element.style.getPropertyValue("--clip-width")).toContain("120px");
  });

  it("keeps clip geometry for fade-only drags", () => {
    const element = createMockElement();
    const preview: AudioClip = {
      ...audioClip,
      fadeInBeats: 2,
      fadeOutBeats: 3,
    };

    paintAudioClipPreview(element, preview, audioClip, 24, "fade-in");

    expect(element.style.getPropertyValue("--clip-left")).toContain("96px");
    expect(element.style.getPropertyValue("--clip-width")).toContain("192px");
  });
});

describe("clearAudioClipPreview", () => {
  it("restores baseline geometry for fade-only drags", () => {
    const element = createMockElement();
    const preview: AudioClip = {
      ...audioClip,
      fadeInBeats: 3,
      fadeOutBeats: 1,
    };

    paintAudioClipPreview(element, preview, audioClip, 24, "fade-out");
    clearAudioClipPreview(element, audioClip, 24, "fade-out");

    expect(element.style.getPropertyValue("--clip-left")).toContain("96px");
    expect(element.style.getPropertyValue("--clip-width")).toContain("192px");
    expect(element.hasAttribute(AUDIO_CLIP_PREVIEW_ACTIVE_ATTR)).toBe(false);
  });

  it("restores baseline geometry and clears preview vars", () => {
    const element = createMockElement();
    const preview: AudioClip = {
      ...audioClip,
      startBeat: 6,
      durationBeats: 6,
      fadeInBeats: 0.25,
      fadeOutBeats: 0.75,
    };

    paintAudioClipPreview(element, preview, audioClip, 24, "trim-start");
    clearAudioClipPreview(element, audioClip, 24, "trim-start");

    expect(element.hasAttribute(AUDIO_CLIP_PREVIEW_ACTIVE_ATTR)).toBe(false);
    expect(element.style.getPropertyValue(AUDIO_CLIP_PREVIEW_DURATION_VAR)).toBe("");
    expect(element.style.getPropertyValue("--clip-left")).toContain("96px");
    expect(element.style.getPropertyValue("--clip-width")).toContain("192px");
    expect(element.classList.contains("is-dragging")).toBe(false);
  });
});

describe("readAudioClipPreviewOverrides", () => {
  it("returns fallback values when preview is inactive", () => {
    const element = createMockElement();

    expect(
      readAudioClipPreviewOverrides(element, {
        sourceOffsetBeats: 1,
        durationBeats: 4,
        fadeInBeats: 0.5,
        fadeOutBeats: 0.5,
      }),
    ).toEqual({
      sourceOffsetBeats: 1,
      durationBeats: 4,
      fadeInBeats: 0.5,
      fadeOutBeats: 0.5,
    });
  });

  it("reads active preview vars from the clip element", () => {
    const element = createMockElement();
    paintAudioClipPreview(
      element,
      {
        ...audioClip,
        sourceOffsetBeats: 3,
        durationBeats: 5,
        fadeInBeats: 0.75,
        fadeOutBeats: 1.25,
      },
      audioClip,
      24,
      "fade-in",
    );

    expect(
      readAudioClipPreviewOverrides(element, {
        sourceOffsetBeats: 0,
        durationBeats: 8,
        fadeInBeats: 1,
        fadeOutBeats: 2,
      }),
    ).toEqual({
      sourceOffsetBeats: 3,
      durationBeats: 5,
      fadeInBeats: 0.75,
      fadeOutBeats: 1.25,
    });
  });
});

describe("subscribeAudioClipPreview", () => {
  it("notifies only listeners for the matching clip", () => {
    const matchingListener = vi.fn();
    const otherListener = vi.fn();
    const unsubscribeMatching = subscribeAudioClipPreview("clip-audio", matchingListener);
    const unsubscribeOther = subscribeAudioClipPreview("clip-other", otherListener);
    const element = createMockElement();

    paintAudioClipPreview(element, audioClip, audioClip, 24, "fade-out");

    expect(matchingListener).toHaveBeenCalledTimes(1);
    expect(otherListener).not.toHaveBeenCalled();

    unsubscribeMatching();
    unsubscribeOther();
  });

  it("ignores stale deferred clears when a new preview paint starts", () => {
    const rafCallbacks: FrameRequestCallback[] = [];
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      rafCallbacks.push(cb);
      return rafCallbacks.length;
    });

    const flushDeferredClear = () => {
      while (rafCallbacks.length > 0) {
        const callbacks = rafCallbacks.splice(0, rafCallbacks.length);
        for (const callback of callbacks) {
          callback(0);
        }
      }
    };

    const element = createMockElement();
    const preview: AudioClip = {
      ...audioClip,
      fadeInBeats: 3,
      fadeOutBeats: 1,
    };

    paintAudioClipPreview(element, preview, audioClip, 24, "fade-out");
    clearAudioClipPreview(element, audioClip, 24, "fade-out", {
      deferWaveformClear: true,
    });

    paintAudioClipPreview(element, preview, audioClip, 24, "fade-out");
    flushDeferredClear();

    expect(element.hasAttribute(AUDIO_CLIP_PREVIEW_ACTIVE_ATTR)).toBe(true);
    expect(element.style.getPropertyValue(AUDIO_CLIP_PREVIEW_FADE_IN_VAR)).toBe("3");

    vi.unstubAllGlobals();
  });
});
