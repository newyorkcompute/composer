import { describe, expect, it } from "vitest";
import { createEmptyAudioTrack } from "@composer/song";
import { arrangementRows } from "./arrangement-rows";
import { resolveArrangementDrop } from "./drop-import-options";

function fakeScroll(opts: {
  left: number;
  top: number;
  width: number;
  height: number;
  scrollLeft?: number;
  scrollTop?: number;
}) {
  return {
    scrollLeft: opts.scrollLeft ?? 0,
    scrollTop: opts.scrollTop ?? 0,
    getBoundingClientRect: () =>
      ({
        left: opts.left,
        top: opts.top,
        right: opts.left + opts.width,
        bottom: opts.top + opts.height,
        width: opts.width,
        height: opts.height,
      }) as DOMRect,
  };
}

describe("resolveArrangementDrop", () => {
  const baseParams = {
    clipScroll: fakeScroll({
      left: 200,
      top: 100,
      width: 800,
      height: 400,
    }),
    trackScroll: null,
    pixelsPerBeat: 24,
    trackRowHeight: 56,
    lengthBars: 16,
    beatsPerBar: 4,
    rows: arrangementRows({
      tracks: ["trk-a", "trk-b"].map((id) => ({ ...createEmptyAudioTrack(id), id })),
      groups: [],
      sharedEffects: [],
    }),
    snapMode: "beat" as const,
  };

  it("returns only startBeat when dropped outside the arrangement", () => {
    expect(resolveArrangementDrop(50, 200, baseParams).options).toEqual({
      startBeat: undefined,
    });
  });

  it("forces a new track when dropped below existing tracks", () => {
    const options = resolveArrangementDrop(400, 320, baseParams).options;
    expect(options.forceNewTrack).toBe(true);
    expect(options.preferTrackId).toBeUndefined();
    expect(options.startBeat).toBe(8);
  });

  it("prefers the track under the pointer when over the arrangement", () => {
    const options = resolveArrangementDrop(400, 130, baseParams).options;
    expect(options).toEqual({
      startBeat: 8,
      preferTrackId: "trk-a",
      forceNewTrack: false,
    });
  });

  it("snaps startBeat according to snapMode", () => {
    const barSnapped = resolveArrangementDrop(425, 130, {
      ...baseParams,
      snapMode: "bar",
    }).options;
    // raw beat ≈ 9.375 → nearest bar (4 beats) = 8
    expect(barSnapped.startBeat).toBe(8);

    const quarterSnapped = resolveArrangementDrop(425, 130, {
      ...baseParams,
      snapMode: "1/16",
    }).options;
    // raw beat ≈ 9.375 → nearest quarter beat = 9.5
    expect(quarterSnapped.startBeat).toBe(9.5);
  });

  it("returns a grid guide for the track and beat under the pointer", () => {
    const { guide } = resolveArrangementDrop(400, 130, baseParams);
    expect(guide).toEqual({ startBeat: 8, rowIndex: 0 });
  });

  it("starts the song with the first sound, wherever it is dropped", () => {
    const { guide, options } = resolveArrangementDrop(400, 130, {
      ...baseParams,
      rows: [],
    });
    expect(guide).toEqual({ startBeat: 0, rowIndex: null });
    expect(options.startBeat).toBe(0);
  });

  it("omits the guide when the pointer is outside the arrangement", () => {
    const { guide } = resolveArrangementDrop(50, 200, baseParams);
    expect(guide).toBeNull();
  });
});
