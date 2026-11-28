import { describe, expect, it } from "vitest";
import { createDefaultTrackInserts } from "@composer/desktop/shared/track-inserts";
import { createDefaultTrackAutomation } from "@composer/desktop/shared/track-automation";
import { createDefaultTrackSends } from "@composer/desktop/shared/track-sends";

import type { AudioClip, MidiClip, Selection, Track } from "@/lib/project";
import { DEFAULT_AUDIO_CLIP_FIELDS } from "@/lib/project/types";
import {
  applyClipClickSelection,
  applyMarqueeClipSelection,
  findClipOverlappingBeat,
  normalizeMarqueeRect,
  selectionForClipIds,
} from "./clip-lane-selection";

const midiClipA: MidiClip = {
  id: "clip-a",
  trackId: "trk-midi",
  name: "A",
  startBeat: 0,
  durationBeats: 4,
  locked: false,
  notes: [],
};

const midiClipB: MidiClip = {
  id: "clip-b",
  trackId: "trk-midi",
  name: "B",
  startBeat: 4,
  durationBeats: 4,
  locked: false,
  notes: [],
};

const audioClip: AudioClip = {
  id: "clip-c",
  trackId: "trk-audio",
  name: "C",
  startBeat: 8,
  durationBeats: 8,
  assetPath: "assets/audio/hook.wav",
  locked: false,
  ...DEFAULT_AUDIO_CLIP_FIELDS,
};

const tracks: readonly Track[] = [
  {
    id: "trk-midi",
    kind: "midi",
    name: "MIDI",
    volume: 1,
    pan: 0,
    mute: false,
    solo: false,
    locked: false,
    instrumentId: "piano",
    inserts: createDefaultTrackInserts(),
    automation: createDefaultTrackAutomation(),
    sends: createDefaultTrackSends(),
    clips: [midiClipA, midiClipB],
  },
  {
    id: "trk-audio",
    kind: "audio",
    name: "Audio",
    volume: 1,
    pan: 0,
    mute: false,
    solo: false,
    locked: false,
    inserts: createDefaultTrackInserts(),
    automation: createDefaultTrackAutomation(),
    sends: createDefaultTrackSends(),
    clips: [audioClip],
  },
];

const emptySelection: Selection = {
  trackIds: [],
  clipIds: [],
  noteIds: [],
  barRange: null,
};

describe("selectionForClipIds", () => {
  it("maps clip ids to their parent track ids", () => {
    expect(selectionForClipIds(tracks, ["clip-a", "clip-c"])).toEqual({
      trackIds: ["trk-midi", "trk-audio"],
      clipIds: ["clip-a", "clip-c"],
      noteIds: [],
    });
  });

  it("deduplicates track ids when multiple clips share a track", () => {
    expect(selectionForClipIds(tracks, ["clip-a", "clip-b"])).toEqual({
      trackIds: ["trk-midi"],
      clipIds: ["clip-a", "clip-b"],
      noteIds: [],
    });
  });
});

describe("applyClipClickSelection", () => {
  it("replaces selection when additive is false", () => {
    const selection: Selection = {
      ...emptySelection,
      trackIds: ["trk-audio"],
      clipIds: ["clip-c"],
    };

    expect(
      applyClipClickSelection("clip-a", "trk-midi", tracks, selection, false),
    ).toEqual({
      ...selection,
      trackIds: ["trk-midi"],
      clipIds: ["clip-a"],
      noteIds: [],
    });
  });

  it("toggles clip membership when additive is true", () => {
    const selection: Selection = {
      ...emptySelection,
      trackIds: ["trk-midi"],
      clipIds: ["clip-a"],
    };

    const added = applyClipClickSelection("clip-b", "trk-midi", tracks, selection, true);
    expect(added.clipIds).toEqual(["clip-a", "clip-b"]);
    expect(added.trackIds).toEqual(["trk-midi"]);

    const removed = applyClipClickSelection("clip-a", "trk-midi", tracks, added, true);
    expect(removed.clipIds).toEqual(["clip-b"]);
    expect(removed.trackIds).toEqual(["trk-midi"]);
  });
});

describe("applyMarqueeClipSelection", () => {
  it("replaces selection when additive is false", () => {
    expect(applyMarqueeClipSelection(["clip-a"], ["clip-b", "clip-c"], false)).toEqual([
      "clip-b",
      "clip-c",
    ]);
  });

  it("toggles marquee ids when additive is true", () => {
    expect(applyMarqueeClipSelection(["clip-a", "clip-b"], ["clip-b", "clip-c"], true)).toEqual([
      "clip-a",
      "clip-c",
    ]);
  });
});

describe("normalizeMarqueeRect", () => {
  it("orders coordinates and clamps to bounds", () => {
    expect(
      normalizeMarqueeRect(120, 80, 20, 10, { width: 100, height: 60 }),
    ).toEqual({
      left: 20,
      top: 10,
      width: 80,
      height: 50,
    });
  });

  it("clamps width and height to zero when the rect is past the bounds", () => {
    expect(
      normalizeMarqueeRect(150, 70, 160, 80, { width: 100, height: 60 }),
    ).toEqual({
      left: 150,
      top: 70,
      width: 0,
      height: 0,
    });
  });

  it("finds audio and midi clips from beat position", () => {
    const midiTrack = tracks[0];
    const audioTrack = tracks[1];
    expect(findClipOverlappingBeat(midiTrack, 1)?.id).toBe("clip-a");
    expect(findClipOverlappingBeat(midiTrack, 5)?.id).toBe("clip-b");
    expect(findClipOverlappingBeat(audioTrack, 10)?.id).toBe("clip-c");
    expect(findClipOverlappingBeat(audioTrack, 0)).toBeNull();
  });
});
