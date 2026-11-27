import { describe, expect, it } from "vitest";
import type { MidiClip, Track } from "@/lib/project";
import {
  areTrackRowPropsEqual,
  createOpenTrackSelection,
  createSelectTrackSelection,
  getTrackRowDensity,
  resolveClipIdForTrackOpen,
  type TrackRowProps,
} from "./track-list";

const midiClip = (
  id: string,
  startBeat: number,
  durationBeats: number,
): MidiClip => ({
  id,
  trackId: "trk",
  name: id,
  startBeat,
  durationBeats,
  locked: false,
  notes: [],
});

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

describe("resolveClipIdForTrackOpen", () => {
  const track = midiTrack("trk-a", {
    clips: [
      midiClip("clip-a", 0, 4),
      midiClip("clip-b", 8, 4),
      midiClip("clip-c", 16, 4),
    ],
  });

  it("prefers the clip under the playhead", () => {
    expect(resolveClipIdForTrackOpen(track, 9)).toBe("clip-b");
  });

  it("falls back to the first clip when nothing else matches", () => {
    expect(resolveClipIdForTrackOpen(track, 100)).toBe("clip-a");
  });

  it("returns null when the track has no clips", () => {
    expect(resolveClipIdForTrackOpen(midiTrack("empty"), 0)).toBeNull();
  });
});

describe("createOpenTrackSelection", () => {
  it("selects the track and focused clip while preserving bar range", () => {
    const track = midiTrack("trk-bass", {
      clips: [midiClip("clip-bass", 0, 8)],
    });
    const barRange = { startBar: 4, endBar: 8 };
    expect(createOpenTrackSelection(track, barRange, 2)).toEqual({
      trackIds: ["trk-bass"],
      clipIds: ["clip-bass"],
      noteIds: [],
      barRange,
    });
  });
});

describe("areTrackRowPropsEqual", () => {
  const dispatch = () => {};
  const onSelectTrack = () => {};
  const onOpenTrack = () => {};
  const baseTrack = midiTrack("trk-a");

  const onBeginTrackDrag = () => {};
  const props: TrackRowProps = {
    track: baseTrack,
    index: 0,
    isSelected: false,
    isDragging: false,
    reorderShiftPx: 0,
    isAudible: true,
    accentColor: "var(--track-0)",
    trackRowHeight: 56,
    dispatch,
    onSelectTrack,
    onOpenTrack,
    onBeginTrackDrag,
    automationUi: { visible: false },
    project: { lengthBars: 4, timeSignature: { beatsPerBar: 4, beatUnit: 4 } },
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

  it("re-renders when selection, audibility, or reorder shift changes", () => {
    expect(areTrackRowPropsEqual(props, { ...props, isSelected: true })).toBe(false);
    expect(areTrackRowPropsEqual(props, { ...props, isAudible: false })).toBe(false);
    expect(areTrackRowPropsEqual(props, { ...props, reorderShiftPx: 48 })).toBe(false);
    expect(areTrackRowPropsEqual(props, { ...props, isDragging: true })).toBe(false);
  });

  it("re-renders when row height changes", () => {
    expect(areTrackRowPropsEqual(props, { ...props, trackRowHeight: 72 })).toBe(false);
  });
});
