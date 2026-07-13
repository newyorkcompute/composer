import { describe, expect, it, vi } from "vitest";
import type { MidiClip } from "@/lib/project";
import type { ClipGroupItem } from "@/lib/editor/clip-edit";

const { getCurrentBeat } = vi.hoisted(() => ({
  getCurrentBeat: vi.fn(() => 10),
}));

vi.mock("@/lib/audio/playback-engine", () => ({
  playbackEngine: {
    getCurrentBeat,
  },
}));

import {
  resolveSplitBeatAtActionTime,
  splitEligibleItems,
} from "./useArrangementClipCommands";

const midiClip: MidiClip = {
  id: "clip-1",
  trackId: "trk-1",
  name: "Clip",
  startBeat: 8,
  durationBeats: 4,
  locked: false,
  notes: [],
};

function midiItem(
  clip: MidiClip,
  overrides: Partial<ClipGroupItem> = {},
): ClipGroupItem {
  return {
    kind: "midi",
    trackId: clip.trackId,
    trackIndex: 0,
    clip,
    ...overrides,
  };
}

describe("resolveSplitBeatAtActionTime", () => {
  it("reads the engine beat at call time without a React subscription", () => {
    getCurrentBeat.mockReturnValue(10.3);
    expect(resolveSplitBeatAtActionTime("beat", 4)).toBe(10);
    expect(getCurrentBeat).toHaveBeenCalledTimes(1);

    getCurrentBeat.mockReturnValue(11.7);
    expect(resolveSplitBeatAtActionTime("beat", 4)).toBe(12);
    expect(getCurrentBeat).toHaveBeenCalledTimes(2);
  });
});

describe("splitEligibleItems", () => {
  it("keeps only unlocked clips whose interior contains the split beat", () => {
    const items = [
      midiItem(midiClip),
      midiItem({ ...midiClip, id: "clip-2", locked: true }),
      midiItem({
        ...midiClip,
        id: "clip-3",
        startBeat: 0,
        durationBeats: 4,
      }),
    ];

    expect(splitEligibleItems(items, 10).map((item) => item.clip.id)).toEqual([
      "clip-1",
    ]);
    expect(splitEligibleItems(items, 8)).toEqual([]);
    expect(splitEligibleItems(items, 12)).toEqual([]);
  });
});
