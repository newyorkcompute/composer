import { describe, expect, it } from "vitest";
import type { AudioClip } from "@composer/song";
import { DEFAULT_AUDIO_CLIP_FIELDS } from "@composer/song/types";
import {
  audioClipSourceEndBeats,
  audioClipSourceStartBeats,
  audioSourceDurationBeats,
  dbToGain,
  gainToDb,
  MIN_CLIP_DURATION_BEATS,
  resizeAudioClipLoop,
  setAudioClipFadeIn,
  setAudioClipFadeOut,
  setAudioClipGain,
  sourceDurationSecondsToBeats,
  trimAudioClipEnd,
  trimAudioClipStart,
} from "./audio-clip-edit";
import { CLIP_SNAP_BEATS } from "@composer/song/clip-edit";

const baseClip: AudioClip = {
  id: "clip-audio",
  trackId: "trk-audio",
  name: "Audio",
  startBeat: 8,
  durationBeats: 8,
  assetPath: "assets/audio/hook.wav",
  locked: false,
  ...DEFAULT_AUDIO_CLIP_FIELDS,
};

describe("audio-clip-edit", () => {
  describe("source extent helpers", () => {
    it("reads source start and end from clip offsets", () => {
      const clip = { ...baseClip, sourceOffsetBeats: 4 };
      expect(audioClipSourceStartBeats(clip)).toBe(4);
      expect(audioClipSourceEndBeats(clip)).toBe(12);
      expect(audioClipSourceStartBeats(baseClip)).toBe(0);
      expect(audioClipSourceEndBeats(baseClip)).toBe(8);
    });

    it("converts source duration seconds to beats", () => {
      expect(sourceDurationSecondsToBeats(60, 120)).toBe(120);
      expect(sourceDurationSecondsToBeats(30, 120)).toBe(60);
      expect(audioSourceDurationBeats(60, 120)).toBe(120);
      expect(audioSourceDurationBeats(null, 120)).toBeNull();
      expect(audioSourceDurationBeats(undefined, 120)).toBeNull();
    });
  });

  describe("trimAudioClipStart", () => {
    it("left inward trim updates start, offset, and duration while keeping right edge fixed", () => {
      const clip = { ...baseClip, sourceOffsetBeats: 2 };
      const trimmed = trimAudioClipStart(clip, 10, {
        maxBeat: 48,
        sourceDurationBeats: 32,
      });

      expect(trimmed).toMatchObject({
        startBeat: 10,
        durationBeats: 6,
        sourceOffsetBeats: 4,
      });
      expect(trimmed.startBeat + trimmed.durationBeats).toBe(16);
      expect(audioClipSourceEndBeats(trimmed)).toBe(10);
    });

    it("blocks left outward trim when source duration is unknown", () => {
      const clip = { ...baseClip, sourceOffsetBeats: 4 };
      const trimmed = trimAudioClipStart(clip, 4, { maxBeat: 48 });

      expect(trimmed).toBe(clip);
      expect(trimmed.startBeat).toBe(8);
      expect(trimmed.sourceOffsetBeats).toBe(4);
    });

    it("allows left outward trim when source duration is known and offset can decrease", () => {
      const clip = { ...baseClip, sourceOffsetBeats: 4 };
      const trimmed = trimAudioClipStart(clip, 4, {
        maxBeat: 48,
        sourceDurationBeats: 32,
      });

      expect(trimmed).toMatchObject({
        startBeat: 4,
        durationBeats: 12,
        sourceOffsetBeats: 0,
      });
      expect(trimmed.startBeat + trimmed.durationBeats).toBe(16);
    });

    it("cannot trim left edge below timeline zero", () => {
      const clip = { ...baseClip, startBeat: 2, sourceOffsetBeats: 6 };
      const trimmed = trimAudioClipStart(clip, -4, {
        maxBeat: 48,
        sourceDurationBeats: 32,
      });

      expect(trimmed.startBeat).toBe(0);
      expect(trimmed.sourceOffsetBeats).toBe(4);
      expect(trimmed.durationBeats).toBe(10);
    });

    it("cannot make source offset negative", () => {
      const clip = { ...baseClip, sourceOffsetBeats: 2 };
      const trimmed = trimAudioClipStart(clip, 0, {
        maxBeat: 48,
        sourceDurationBeats: 32,
      });

      expect(trimmed.startBeat).toBe(6);
      expect(trimmed.sourceOffsetBeats).toBe(0);
      expect(trimmed.durationBeats).toBe(10);
    });

    it("snaps left trim to the provided grid", () => {
      const trimmed = trimAudioClipStart(baseClip, 9.37, {
        maxBeat: 48,
        snap: CLIP_SNAP_BEATS,
        sourceDurationBeats: 32,
      });

      expect(trimmed.startBeat).toBe(9.25);
      expect(trimmed.durationBeats).toBe(6.75);
    });

    it("returns the same reference for a no-op left trim", () => {
      const clip = { ...baseClip, sourceOffsetBeats: 2 };
      const trimmed = trimAudioClipStart(clip, 8, {
        maxBeat: 48,
        sourceDurationBeats: 32,
      });
      expect(Object.is(trimmed, clip)).toBe(true);
    });

    it("clamps fades after aggressive left trim", () => {
      const clip = {
        ...baseClip,
        sourceOffsetBeats: 0,
        fadeInBeats: 6,
        fadeOutBeats: 4,
      };
      const trimmed = trimAudioClipStart(clip, 14, {
        maxBeat: 48,
        sourceDurationBeats: 32,
      });

      expect(trimmed).toMatchObject({
        startBeat: 14,
        durationBeats: 2,
        fadeInBeats: 2,
        fadeOutBeats: 0,
      });
    });
  });

  describe("trimAudioClipEnd", () => {
    it("right inward trim shortens duration only", () => {
      const clip = { ...baseClip, sourceOffsetBeats: 2 };
      const trimmed = trimAudioClipEnd(clip, 12, {
        maxBeat: 48,
        sourceDurationBeats: 32,
      });

      expect(trimmed).toMatchObject({
        startBeat: 8,
        durationBeats: 4,
        sourceOffsetBeats: 2,
      });
    });

    it("right outward trim lengthens duration when bounds allow", () => {
      const trimmed = trimAudioClipEnd(baseClip, 20, {
        maxBeat: 48,
        sourceDurationBeats: 32,
      });

      expect(trimmed.durationBeats).toBe(12);
      expect(trimmed.startBeat).toBe(8);
    });

    it("blocks right outward trim when source duration is unknown", () => {
      const trimmed = trimAudioClipEnd(baseClip, 20, {
        maxBeat: 48,
        sourceDurationBeats: null,
      });

      expect(Object.is(trimmed, baseClip)).toBe(true);
      expect(trimmed.durationBeats).toBe(8);
    });

    it("blocks right outward trim past known source end", () => {
      const clip = { ...baseClip, sourceOffsetBeats: 4 };
      const trimmed = trimAudioClipEnd(clip, 32, {
        maxBeat: 48,
        sourceDurationBeats: 12,
      });

      expect(trimmed.durationBeats).toBe(8);
      expect(audioClipSourceEndBeats(trimmed)).toBe(12);
    });

    it("blocks right outward trim past project maxBeat", () => {
      const trimmed = trimAudioClipEnd(baseClip, 64, {
        maxBeat: 20,
        sourceDurationBeats: 32,
      });

      expect(trimmed.startBeat + trimmed.durationBeats).toBe(20);
      expect(trimmed.durationBeats).toBe(12);
    });

    it("snaps right trim to the provided grid", () => {
      const trimmed = trimAudioClipEnd(baseClip, 15.37, {
        maxBeat: 48,
        snap: CLIP_SNAP_BEATS,
        sourceDurationBeats: 32,
      });

      expect(trimmed.startBeat + trimmed.durationBeats).toBe(15.25);
      expect(trimmed.durationBeats).toBe(7.25);
    });

    it("returns the same reference for a no-op right trim", () => {
      const trimmed = trimAudioClipEnd(baseClip, 16, {
        maxBeat: 48,
        sourceDurationBeats: 32,
      });
      expect(Object.is(trimmed, baseClip)).toBe(true);
    });

    it("clamps fades after aggressive right trim", () => {
      const clip = {
        ...baseClip,
        fadeInBeats: 2,
        fadeOutBeats: 6,
      };
      const trimmed = trimAudioClipEnd(clip, 10, {
        maxBeat: 48,
        sourceDurationBeats: 32,
      });

      expect(trimmed).toMatchObject({
        durationBeats: 2,
        fadeInBeats: 2,
        fadeOutBeats: 0,
      });
    });
  });

  describe("fade and gain setters", () => {
    it("clamps fade in against fade out and duration", () => {
      const clip = { ...baseClip, fadeOutBeats: 3 };
      expect(setAudioClipFadeIn(clip, 10)).toMatchObject({
        fadeInBeats: 5,
        fadeOutBeats: 3,
      });
      expect(setAudioClipFadeIn({ ...clip, fadeInBeats: 2 }, -1)).toMatchObject({
        fadeInBeats: 0,
      });
      expect(Object.is(setAudioClipFadeIn(clip, 0), clip)).toBe(true);
    });

    it("clamps fade out against fade in and duration", () => {
      const clip = { ...baseClip, fadeInBeats: 2 };
      expect(setAudioClipFadeOut(clip, 10)).toMatchObject({
        fadeInBeats: 2,
        fadeOutBeats: 6,
      });
      expect(setAudioClipFadeOut({ ...clip, fadeOutBeats: 2 }, -1)).toMatchObject({
        fadeOutBeats: 0,
      });
      expect(Object.is(setAudioClipFadeOut(clip, 0), clip)).toBe(true);
    });

    it("sets a new fade on a clip that a split left part of one", () => {
      const part = {
        ...baseClip,
        fadeInBeats: 1,
        fadeInOffsetBeats: 1,
        fadeOutBeats: 5,
        fadeOutAnchorBeats: 6,
      };
      expect(setAudioClipFadeOut(part, 4)).toMatchObject({ fadeOutBeats: 4, fadeOutAnchorBeats: 0 });
      expect(setAudioClipFadeIn(part, 4)).toMatchObject({ fadeInBeats: 4, fadeInOffsetBeats: 0 });
    });

    it("mutually excludes overlapping fades", () => {
      const clip = { ...baseClip, fadeInBeats: 2, fadeOutBeats: 2 };
      const withFadeIn = setAudioClipFadeIn(clip, 7);
      expect(withFadeIn.fadeInBeats).toBe(6);
      expect(withFadeIn.fadeOutBeats).toBe(2);

      const withFadeOut = setAudioClipFadeOut(withFadeIn, 7);
      expect(withFadeOut.fadeInBeats).toBe(6);
      expect(withFadeOut.fadeOutBeats).toBe(2);
    });

    it("clamps gain to 0–2 and no-ops when unchanged", () => {
      const clip = { ...baseClip, gain: 1 };
      expect(setAudioClipGain(clip, 3).gain).toBe(2);
      expect(setAudioClipGain(clip, -1).gain).toBe(0);
      expect(Object.is(setAudioClipGain(clip, 1), clip)).toBe(true);
    });
  });

  describe("gain display helpers", () => {
    it("converts linear gain and dB in both directions", () => {
      expect(gainToDb(1)).toBeCloseTo(0);
      expect(gainToDb(2)).toBeCloseTo(6.0206, 3);
      expect(gainToDb(0)).toBe(Number.NEGATIVE_INFINITY);

      expect(dbToGain(0)).toBeCloseTo(1);
      expect(dbToGain(6.0206)).toBeCloseTo(2, 2);
      expect(dbToGain(Number.NEGATIVE_INFINITY)).toBe(0);
    });
  });

  it("exports minimum clip duration constant", () => {
    expect(MIN_CLIP_DURATION_BEATS).toBe(0.001);
  });

  describe("resizeAudioClipLoop", () => {
    it("repeats the clip when dragged past its current duration", () => {
      const looped = resizeAudioClipLoop(baseClip, 24, { maxBeat: 48, snap: 1 });
      expect(looped).toMatchObject({
        startBeat: 8,
        durationBeats: 24,
        loopLengthBeats: 8,
      });
    });

    it("clears loopLengthBeats when dragged back to one cycle", () => {
      const looped = { ...baseClip, durationBeats: 24, loopLengthBeats: 8 };
      const unlooped = resizeAudioClipLoop(looped, 8, { maxBeat: 48, snap: 1 });
      expect(unlooped.durationBeats).toBe(8);
      expect(unlooped.loopLengthBeats).toBeUndefined();
    });

    it("clamps loop duration to project maxBeat and minimum source cycle", () => {
      const looped = resizeAudioClipLoop(baseClip, 100, { maxBeat: 32, snap: null });
      expect(looped.durationBeats).toBe(24);
      expect(looped.loopLengthBeats).toBe(8);

      const clampedMin = resizeAudioClipLoop(looped, 2, { maxBeat: 32, snap: null });
      expect(clampedMin.durationBeats).toBe(8);
      expect(clampedMin.loopLengthBeats).toBeUndefined();
    });

    it("clears loop mode when bottom-right trimAudioClipEnd edits a looped clip", () => {
      const looped = { ...baseClip, durationBeats: 24, loopLengthBeats: 8 };
      const trimmed = trimAudioClipEnd(looped, 14, {
        maxBeat: 48,
        sourceDurationBeats: 16,
      });
      expect(trimmed.durationBeats).toBe(6);
      expect(trimmed.loopLengthBeats).toBeUndefined();
    });

    it("respects source audio bounds when extending a looped clip via trimAudioClipEnd", () => {
      const looped = { ...baseClip, durationBeats: 24, loopLengthBeats: 8 };
      const trimmed = trimAudioClipEnd(looped, 40, {
        maxBeat: 48,
        sourceDurationBeats: 12,
      });
      expect(trimmed.durationBeats).toBe(12);
      expect(trimmed.loopLengthBeats).toBeUndefined();
    });

    it("starts a loop at one of its rounds when it is trimmed past the first", () => {
      const looped = { ...baseClip, durationBeats: 24, loopLengthBeats: 8 };
      const options = { maxBeat: 48, sourceDurationBeats: 8 };
      expect(trimAudioClipStart(looped, 17, options)).toMatchObject({
        startBeat: 16,
        durationBeats: 16,
        loopLengthBeats: 8,
        sourceOffsetBeats: 0,
      });
      const lastRound = trimAudioClipStart(looped, 24, options);
      expect(lastRound).toMatchObject({ startBeat: 24, durationBeats: 8, sourceOffsetBeats: 0 });
      expect(lastRound.loopLengthBeats).toBeUndefined();
    });

    it("updates loopLengthBeats cleanly when trimming start on a looped audio clip", () => {
      const looped = { ...baseClip, durationBeats: 24, loopLengthBeats: 8 };
      const trimmed = trimAudioClipStart(looped, 10, {
        maxBeat: 48,
        sourceDurationBeats: 32,
      });
      expect(trimmed.startBeat).toBe(10);
      expect(trimmed.durationBeats).toBe(22);
      expect(trimmed.loopLengthBeats).toBe(6);
    });
  });
});
