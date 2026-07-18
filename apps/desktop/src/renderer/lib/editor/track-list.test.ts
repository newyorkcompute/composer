import { describe, expect, it } from "vitest";
import type { Track } from "@/lib/project";
import {
  areTrackRowPropsEqual,
  createSelectTrackSelection,
  getTrackRowDensity,
} from "./track-list";

const midiTrack = (id: string, overrides: Partial<Track> = {}): Track =>
  ({
    id,
    name: id,
    kind: "midi",
    instrumentId: "piano",
    mute: false,
    solo: false,
    volume: 0.8,
    pan: 0,
    clips: [],
    ...overrides,
  }) as Track;

describe("getTrackRowDensity", () => {
  it("maps row heights to density tiers", () => {
    expect(getTrackRowDensity(32)).toBe("compact");
    expect(getTrackRowDensity(40)).toBe("compact");
    expect(getTrackRowDensity(56)).toBe("default");
    expect(getTrackRowDensity(72)).toBe("spacious");
    expect(getTrackRowDensity(96)).toBe("spacious");
  });
});

describe("createSelectTrackSelection", () => {
  it("selects only the clicked track while preserving bar range", () => {
    const barRange = { startBar: 4, endBar: 8 };
    expect(createSelectTrackSelection("trk-bass", barRange)).toEqual({
      trackIds: ["trk-bass"],
      clipIds: [],
      noteIds: [],
      barRange,
    });
  });
});

describe("areTrackRowPropsEqual", () => {
  const dispatch = () => {};
  const onSelectTrack = () => {};
  const baseTrack = midiTrack("trk-a");

  const props = {
    track: baseTrack,
    index: 0,
    isSelected: false,
    isAudible: true,
    trackRowHeight: 56,
    dispatch,
    onSelectTrack,
  };

  it("skips re-render when row data and callbacks are unchanged", () => {
    expect(areTrackRowPropsEqual(props, { ...props })).toBe(true);
  });

  it("re-renders when track reference changes", () => {
    expect(
      areTrackRowPropsEqual(props, {
        ...props,
        track: { ...baseTrack, volume: 0.5 },
      }),
    ).toBe(false);
  });

  it("re-renders when selection or audibility changes", () => {
    expect(areTrackRowPropsEqual(props, { ...props, isSelected: true })).toBe(false);
    expect(areTrackRowPropsEqual(props, { ...props, isAudible: false })).toBe(false);
  });

  it("re-renders when row height changes", () => {
    expect(areTrackRowPropsEqual(props, { ...props, trackRowHeight: 72 })).toBe(false);
  });
});
