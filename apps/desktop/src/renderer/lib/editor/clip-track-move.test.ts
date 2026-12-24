import { describe, expect, it } from "vitest";
import type { AudioClip, MidiClip } from "@composer/song";
import { createEmptyMidiTrack } from "@composer/song/helpers";
import { DEMO_AUDIO_TRACK } from "@composer/song/test-fixtures";
import { DEFAULT_AUDIO_CLIP_FIELDS } from "@composer/song/types";
import type { ClipGroupItem, DestinationTrackRef } from "@composer/song/clip-edit";
import {
  applyClipGroupTrackOffset,
  buildClipGroupArrangementMove,
  clipsForTrackWithMovePreview,
  destinationTracksFromProject,
  resolveClipGroupTrackOffset,
} from "./clip-track-move";

const midiClip: MidiClip = {
  id: "clip-midi",
  trackId: "trk-midi",
  name: "MIDI",
  startBeat: 8,
  durationBeats: 4,
  locked: false,
  notes: [{ id: "n1", pitch: 60, startBeat: 8, durationBeats: 1, velocity: 90 }],
};

const audioClip: AudioClip = {
  id: "clip-audio",
  trackId: "trk-audio",
  name: "Audio",
  startBeat: 12,
  durationBeats: 8,
  assetPath: "assets/audio/hook.wav",
  locked: false,
  ...DEFAULT_AUDIO_CLIP_FIELDS,
};

const destinationTracks: DestinationTrackRef[] = [
  { id: "trk-midi", kind: "midi" },
  { id: "trk-midi-2", kind: "midi" },
  { id: "trk-audio", kind: "audio" },
  { id: "trk-audio-2", kind: "audio" },
];

function midiItem(
  clip: MidiClip = midiClip,
  trackIndex = 0,
  trackId = clip.trackId,
): ClipGroupItem {
  return { kind: "midi", trackId, trackIndex, clip };
}

function audioItem(
  clip: AudioClip = audioClip,
  trackIndex = 2,
  trackId = clip.trackId,
): ClipGroupItem {
  return { kind: "audio", trackId, trackIndex, clip };
}

describe("resolveClipGroupTrackOffset", () => {
  it("returns the offset when every clip can land on a matching track", () => {
    expect(
      resolveClipGroupTrackOffset(
        [midiItem()],
        midiClip.id,
        1,
        destinationTracks,
      ),
    ).toBe(1);
  });

  it("rejects a drop onto a track of the other kind", () => {
    expect(
      resolveClipGroupTrackOffset(
        [midiItem()],
        midiClip.id,
        2,
        destinationTracks,
      ),
    ).toBe(0);
  });

  it("rejects a group move that would push any clip off a matching track", () => {
    const secondMidi: MidiClip = {
      ...midiClip,
      id: "clip-midi-2",
      trackId: "trk-midi-2",
    };
    expect(
      resolveClipGroupTrackOffset(
        [midiItem(), midiItem(secondMidi, 1, "trk-midi-2")],
        midiClip.id,
        1,
        destinationTracks,
      ),
    ).toBe(0);
  });
});

describe("buildClipGroupArrangementMove", () => {
  it("builds a relocate patch when a MIDI clip changes tracks", () => {
    const moved = buildClipGroupArrangementMove({
      items: [midiItem()],
      rawDeltaBeats: 0,
      maxBeat: 48,
      snap: null,
      trackOffset: 1,
      destinationTracks,
    });

    expect(moved?.patches).toEqual([
      {
        type: "relocateMidiClip",
        fromTrackId: "trk-midi",
        toTrackId: "trk-midi-2",
        clip: expect.objectContaining({
          id: midiClip.id,
          trackId: "trk-midi-2",
          startBeat: 8,
        }),
      },
    ]);
  });

  it("builds a relocate patch when an audio clip changes tracks and time", () => {
    const moved = buildClipGroupArrangementMove({
      items: [audioItem()],
      rawDeltaBeats: 2,
      maxBeat: 48,
      snap: null,
      trackOffset: 1,
      destinationTracks,
    });

    expect(moved?.patches).toEqual([
      {
        type: "relocateAudioClip",
        fromTrackId: "trk-audio",
        toTrackId: "trk-audio-2",
        clip: expect.objectContaining({
          id: audioClip.id,
          trackId: "trk-audio-2",
          startBeat: 14,
        }),
      },
    ]);
  });

  it("preserves startBeat for a zero-delta track relocate", () => {
    const moved = buildClipGroupArrangementMove({
      items: [
        midiItem({
          ...midiClip,
          id: "clip-move-test",
          trackId: "trk-drums",
          startBeat: 16,
          durationBeats: 8,
          notes: [],
        }),
      ],
      rawDeltaBeats: 0,
      maxBeat: 192,
      snap: null,
      trackOffset: 1,
      destinationTracks: [
        { id: "trk-drums", kind: "midi" },
        { id: "trk-chords", kind: "midi" },
      ],
    });

    expect(moved?.items[0]?.clip.startBeat).toBe(16);
  });

  it("keeps same-track moves as replace patches", () => {
    const moved = buildClipGroupArrangementMove({
      items: [midiItem()],
      rawDeltaBeats: 2,
      maxBeat: 48,
      snap: 1,
      trackOffset: 0,
      destinationTracks,
    });

    expect(moved?.patches).toEqual([
      {
        type: "replaceMidiClip",
        trackId: "trk-midi",
        clipId: midiClip.id,
        clip: expect.objectContaining({ startBeat: 10 }),
      },
    ]);
  });
});

describe("applyClipGroupTrackOffset", () => {
  it("returns null when the destination kind does not match", () => {
    expect(applyClipGroupTrackOffset([midiItem()], 2, destinationTracks)).toBeNull();
  });
});

describe("clipsForTrackWithMovePreview", () => {
  const midiTrack = {
    ...createEmptyMidiTrack("MIDI"),
    id: "trk-midi",
    clips: [midiClip],
  };
  const midiTrack2 = {
    ...createEmptyMidiTrack("MIDI 2"),
    id: "trk-midi-2",
    clips: [],
  };

  it("moves the preview clip onto the destination track", () => {
    const preview = new Map([
      [
        midiClip.id,
        {
          kind: "midi" as const,
          clip: { ...midiClip, trackId: "trk-midi-2" },
        },
      ],
    ]);

    expect(
      clipsForTrackWithMovePreview(midiTrack, [midiTrack, midiTrack2], preview),
    ).toEqual([]);
    expect(
      clipsForTrackWithMovePreview(midiTrack2, [midiTrack, midiTrack2], preview),
    ).toEqual([expect.objectContaining({ id: midiClip.id, trackId: "trk-midi-2" })]);
  });
});

describe("destinationTracksFromProject", () => {
  it("maps track id and kind", () => {
    expect(
      destinationTracksFromProject([
        { ...createEmptyMidiTrack("MIDI"), id: "trk-midi" },
        { ...DEMO_AUDIO_TRACK, id: "trk-audio" },
      ]),
    ).toEqual([
      { id: "trk-midi", kind: "midi" },
      { id: "trk-audio", kind: "audio" },
    ]);
  });
});
