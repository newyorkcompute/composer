import { describe, expect, it } from "vitest";
import type { AudioClip } from "@composer/song";
import { DEFAULT_AUDIO_CLIP_FIELDS } from "@composer/song/types";
import {
  alignmentMaxSourceBeatExtent,
  mapClipBeatsToSourceSeconds,
} from "@composer/desktop/shared/audio-clip-playback-timing";
import {
  audioClipSourceEndBeats,
  audioSourceDurationBeats,
  trimAudioClipEnd,
  trimAudioClipStart,
} from "./audio-clip-edit";
import {
  buildDuplicateClipPatches,
  buildPasteClipPatches,
  normalizeClipsForClipboard,
  splitAudioClipAtBeat,
  type ClipGroupItem,
} from "@composer/song/clip-edit";

const stretchAlignment = {
  requestedDurationSeconds: 8,
  sourceDurationSeconds: 7,
  requestedDurationBeats: 16,
  driftMs: -1000,
  driftBeats: -1,
  tempoBpm: 120,
  mode: "pad" as const,
  sourceSecondsPerBeat: 7 / 16,
};

const stretchClipBase: AudioClip = {
  ...DEFAULT_AUDIO_CLIP_FIELDS,
  id: "clip-a",
  trackId: "trk-a",
  name: "Take",
  startBeat: 8,
  durationBeats: 16,
  assetPath: "assets/take.wav",
  locked: false,
  sourceOffsetBeats: 4,
  fadeInBeats: 2,
  fadeOutBeats: 3,
  alignment: {
    ...stretchAlignment,
    mode: "stretch",
  },
};

function audioItem(clip: AudioClip): ClipGroupItem {
  return { kind: "audio", trackId: "trk-a", trackIndex: 0, clip };
}

describe("stretch clip edit invariants", () => {
  it("maps decoded seconds to stretch beat extent for trim bounds", () => {
    expect(audioSourceDurationBeats(7, 120, stretchClipBase.alignment)).toBe(
      alignmentMaxSourceBeatExtent(stretchClipBase.alignment!),
    );
    expect(mapClipBeatsToSourceSeconds(16, 120, stretchClipBase.alignment)).toBeCloseTo(7, 5);
  });

  it("preserves alignment and sourceSecondsPerBeat across split and second split", () => {
    const first = splitAudioClipAtBeat(stretchClipBase, 16, () => "clip-right");
    expect(first?.left.alignment).toEqual(stretchClipBase.alignment);
    expect(first?.right.sourceOffsetBeats).toBe(12);
    expect(first?.right.alignment).toEqual(stretchClipBase.alignment);

    const second = splitAudioClipAtBeat(first!.right, 18, () => "clip-right-2");
    expect(second?.left.alignment?.sourceSecondsPerBeat).toBe(
      stretchClipBase.alignment!.sourceSecondsPerBeat,
    );
    expect(second?.right.sourceOffsetBeats).toBe(14);
  });

  it("keeps fade envelopes continuous through split", () => {
    const split = splitAudioClipAtBeat(
      { ...stretchClipBase, fadeInBeats: 6, fadeOutBeats: 8 },
      16,
      () => "clip-right",
    );

    expect(split?.left.fadeInBeats).toBe(6);
    expect(split?.right.fadeInBeats).toBe(0);
    expect(split?.left.alignment).toEqual(stretchClipBase.alignment);
    expect(split?.right.alignment).toEqual(stretchClipBase.alignment);
  });

  it("trim start advances sourceOffsetBeats by timeline delta without recomputing ratio", () => {
    const clip = { ...stretchClipBase, durationBeats: 12, sourceOffsetBeats: 4 };
    const trimmed = trimAudioClipStart(clip, 10, {
      maxBeat: 64,
      sourceDurationBeats: alignmentMaxSourceBeatExtent(clip.alignment!),
    });

    expect(trimmed).toMatchObject({
      startBeat: 10,
      durationBeats: 10,
      sourceOffsetBeats: 6,
      alignment: stretchClipBase.alignment,
    });
  });

  it("trim end cannot claim source beyond decoded stretch extent", () => {
    const maxSourceBeats = alignmentMaxSourceBeatExtent(stretchClipBase.alignment!);
    const trimmed = trimAudioClipEnd(stretchClipBase, 32, {
      maxBeat: 64,
      sourceDurationBeats: maxSourceBeats,
    });

    expect(audioClipSourceEndBeats(trimmed)).toBeLessThanOrEqual(maxSourceBeats + 1e-6);
    expect(trimmed.alignment).toEqual(stretchClipBase.alignment);
  });

  it("pad tail trim keeps alignment and does not extend source mapping past decoded audio", () => {
    const padClip: AudioClip = {
      ...stretchClipBase,
      alignment: stretchAlignment,
      durationBeats: 20,
      sourceOffsetBeats: 0,
    };
    const maxSourceBeats = alignmentMaxSourceBeatExtent(stretchAlignment);
    const trimmed = trimAudioClipEnd(padClip, 28, {
      maxBeat: 64,
      sourceDurationBeats: maxSourceBeats,
    });

    expect(trimmed.durationBeats).toBeLessThanOrEqual(maxSourceBeats);
    expect(trimmed.alignment).toEqual(stretchAlignment);
  });

  it("duplicate and paste preserve stretch alignment metadata", () => {
    const clipboard = normalizeClipsForClipboard([audioItem(stretchClipBase)]);
    expect(clipboard?.entries[0]).toMatchObject({
      alignment: stretchClipBase.alignment,
      sourceOffsetBeats: 4,
    });

    const duplicated = buildDuplicateClipPatches({
      items: [audioItem(stretchClipBase)],
      anchorBeat: 24,
      anchorTrackIndex: 0,
      destinationTracks: [{ id: "trk-a", kind: "audio" }],
      maxBeat: 64,
      createClipId: () => "clip-dup",
    });
    const pasted = buildPasteClipPatches({
      clipboard: clipboard!,
      anchorBeat: 32,
      anchorTrackIndex: 0,
      destinationTracks: [{ id: "trk-a", kind: "audio" }],
      maxBeat: 64,
      createClipId: () => "clip-paste",
    });

    expect(duplicated?.patches[0]).toMatchObject({
      type: "addAudioClip",
      clip: { alignment: stretchClipBase.alignment, sourceOffsetBeats: 4 },
    });
    expect(pasted?.patches[0]).toMatchObject({
      type: "addAudioClip",
      clip: { alignment: stretchClipBase.alignment, sourceOffsetBeats: 4 },
    });
  });
});
