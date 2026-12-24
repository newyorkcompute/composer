import { describe, expect, it } from "vitest";
import type { AudioClip } from "@composer/song";
import { DEFAULT_AUDIO_CLIP_FIELDS } from "@composer/song/types";
import {
  applyAudioClipControlKeyboard,
  audioFadeInSliderBounds,
  audioFadeOutSliderBounds,
  audioLoopEndSliderBounds,
  audioTrimEndSliderBounds,
  audioTrimStartSliderBounds,
  parseAudioClipControlKeyboard,
} from "./audio-clip-control-keyboard";

const baseClip: AudioClip = {
  id: "clip-audio",
  trackId: "trk-audio",
  name: "Audio",
  startBeat: 8,
  durationBeats: 8,
  assetPath: "assets/audio/hook.wav",
  locked: false,
  ...DEFAULT_AUDIO_CLIP_FIELDS,
  fadeInBeats: 1,
  fadeOutBeats: 1,
};

const trimOptions = {
  maxBeat: 48,
  sourceDurationBeats: 32,
};

describe("audio-clip-control-keyboard", () => {
  describe("parseAudioClipControlKeyboard", () => {
    it("maps horizontal keys for beat-based controls", () => {
      expect(parseAudioClipControlKeyboard("ArrowRight", false, "fade-in")).toEqual({
        kind: "delta-beats",
        deltaBeats: 0.25,
      });
      expect(parseAudioClipControlKeyboard("ArrowLeft", true, "trim-end")).toEqual({
        kind: "delta-beats",
        deltaBeats: -1,
      });
      expect(parseAudioClipControlKeyboard("ArrowUp", false, "fade-in")).toBeNull();
    });

    it("maps Home and End to extremum steps", () => {
      expect(parseAudioClipControlKeyboard("Home", false, "fade-out")).toEqual({
        kind: "extremum",
        extremum: "min",
      });
      expect(parseAudioClipControlKeyboard("End", false, "fade-in")).toEqual({
        kind: "extremum",
        extremum: "max",
      });
    });
  });

  describe("slider bounds", () => {
    it("exposes trim and fade ranges", () => {
      expect(audioTrimStartSliderBounds(baseClip, trimOptions)).toEqual({
        min: 8,
        max: 15.999,
        now: 8,
      });
      expect(audioTrimEndSliderBounds(baseClip, trimOptions)).toEqual({
        min: 8.001,
        max: 40,
        now: 16,
      });
      expect(audioLoopEndSliderBounds(baseClip, trimOptions)).toEqual({
        min: 16,
        max: 48,
        now: 16,
      });
      expect(audioFadeInSliderBounds(baseClip)).toEqual({
        min: 0,
        max: 7,
        now: 1,
      });
      expect(audioFadeOutSliderBounds(baseClip)).toEqual({
        min: 0,
        max: 7,
        now: 1,
      });
    });
  });

  describe("applyAudioClipControlKeyboard", () => {
    it("nudges fade in with ArrowRight", () => {
      const next = applyAudioClipControlKeyboard(
        "fade-in",
        baseClip,
        { kind: "delta-beats", deltaBeats: 0.25 },
        trimOptions,
      );
      expect(next?.fadeInBeats).toBe(1.25);
    });

    it("nudges fade out opposite horizontal direction", () => {
      const next = applyAudioClipControlKeyboard(
        "fade-out",
        baseClip,
        { kind: "delta-beats", deltaBeats: 0.25 },
        trimOptions,
      );
      expect(next?.fadeOutBeats).toBe(0.75);
    });

    it("trims start and end via keyboard deltas", () => {
      const trimmedStart = applyAudioClipControlKeyboard(
        "trim-start",
        baseClip,
        { kind: "delta-beats", deltaBeats: 1 },
        trimOptions,
      );
      expect(trimmedStart?.startBeat).toBe(9);

      const trimmedEnd = applyAudioClipControlKeyboard(
        "trim-end",
        baseClip,
        { kind: "delta-beats", deltaBeats: -1 },
        trimOptions,
      );
      expect(trimmedEnd?.durationBeats).toBe(7);

      const loopedEnd = applyAudioClipControlKeyboard(
        "loop-end",
        baseClip,
        { kind: "delta-beats", deltaBeats: 8 },
        trimOptions,
      );
      expect(loopedEnd?.durationBeats).toBe(16);
      expect(loopedEnd?.loopLengthBeats).toBe(8);

      const resetLoop = applyAudioClipControlKeyboard(
        "loop-end",
        loopedEnd!,
        { kind: "extremum", extremum: "min" },
        trimOptions,
      );
      expect(resetLoop?.durationBeats).toBe(8);
      expect(resetLoop?.loopLengthBeats).toBeUndefined();
    });
  });
});
