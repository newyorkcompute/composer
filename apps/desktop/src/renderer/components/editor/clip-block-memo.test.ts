import { describe, expect, it } from "vitest";

import { DEFAULT_AUDIO_CLIP_FIELDS } from "@composer/song/types";
import type { AudioClip } from "@composer/song";
import type { ClipBlockProps } from "./ClipBlock";
import { clipBlockPropsAreEqual } from "./clip-block-memo";

function baseAudioClip(overrides: Partial<AudioClip> = {}): AudioClip {
  return {
    id: "clip-a",
    trackId: "trk-a",
    name: "Take",
    startBeat: 0,
    durationBeats: 16,
    assetPath: "assets/a.wav",
    locked: false,
    ...DEFAULT_AUDIO_CLIP_FIELDS,
    alignment: {
      requestedDurationSeconds: 8,
      sourceDurationSeconds: 9,
      requestedDurationBeats: 16,
      driftMs: 1000,
      driftBeats: 1,
      tempoBpm: 120,
      mode: "keep",
      sourceSecondsPerBeat: 9 / 16,
    },
    ...overrides,
  };
}

function baseProps(clip: AudioClip, nextClip: AudioClip): [ClipBlockProps, ClipBlockProps] {
  const shared = {
    isSelected: false,
    isDragging: false,
    isPreview: false,
    isLocked: false,
    trackRowHeight: 80,
    pixelsPerBeat: 24,
    beatsToNextClip: Infinity,
    tempoBpm: 120,
    cacheNamespace: "default",
    trackId: "trk-a",
    trackKind: "audio" as const,
    trackName: "Audio",
    projectMaxBeat: 64,
    audioSnap: null,
    audioSourceDurationBeats: 16,
    onClipPointerDown: () => undefined,
    onClipDoubleClick: () => undefined,
    onClipKeyDown: () => undefined,
  };
  return [
    { ...shared, clip, contents: clip },
    { ...shared, clip: nextClip, contents: nextClip },
  ];
}

describe("clipBlockPropsAreEqual", () => {
  it("treats drift metadata changes as visually different", () => {
    const prevClip = baseAudioClip();
    const nextClip = baseAudioClip({
      alignment: {
        ...prevClip.alignment!,
        driftMs: 2000,
        driftBeats: 2,
      },
    });
    const [prev, next] = baseProps(prevClip, nextClip);
    expect(clipBlockPropsAreEqual(prev, next)).toBe(false);
  });

  it("treats beat detection metadata changes as visually different", () => {
    const prevClip = baseAudioClip();
    const nextClip = baseAudioClip({
      alignment: {
        ...prevClip.alignment!,
        beatDetectionStatus: "high",
        beatDetectionConfidence: 0.9,
        beatDetectionEstimatedBpm: 120,
        beatDetectionTransientCount: 8,
        beatDetectionMatchesProjectTempo: true,
        beatDetectionMethod: "local-transient-bpm",
      },
    });
    const [prev, next] = baseProps(prevClip, nextClip);
    expect(clipBlockPropsAreEqual(prev, next)).toBe(false);
  });

  it("ignores identical alignment payloads", () => {
    const clip = baseAudioClip();
    const [prev, next] = baseProps(clip, { ...clip });
    expect(clipBlockPropsAreEqual(prev, next)).toBe(true);
  });

  it("treats a clip's volume as visually different", () => {
    const [prev, next] = baseProps(baseAudioClip(), baseAudioClip({ gain: 0.5 }));
    expect(clipBlockPropsAreEqual(prev, next)).toBe(false);
  });

  it("treats audio loopLengthBeats changes as visually different", () => {
    const prevClip = baseAudioClip({ durationBeats: 16 });
    const nextClip = baseAudioClip({ durationBeats: 16, loopLengthBeats: 8 });
    const [prev, next] = baseProps(prevClip, nextClip);
    expect(clipBlockPropsAreEqual(prev, next)).toBe(false);
  });

  it("draws a clip again at each place it is dragged to", () => {
    const contents = baseAudioClip();
    const [still, moved] = baseProps(contents, baseAudioClip({ startBeat: 4 }));
    expect(clipBlockPropsAreEqual(still, { ...moved, contents })).toBe(false);
    expect(clipBlockPropsAreEqual({ ...moved, contents }, { ...moved, contents })).toBe(true);
  });
});
