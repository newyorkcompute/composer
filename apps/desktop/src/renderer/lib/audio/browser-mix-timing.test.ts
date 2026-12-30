import type { Track } from "@composer/song";
import { createMidiTrackFixture } from "@/components/editor/track-list/track-insert-test-fixtures";
import { createTrackInsert, withSidechain, type TrackInserts } from "@composer/song/track-inserts";
import { describe, expect, it } from "vitest";
import { lineUpBrowserMix } from "./browser-mix-timing";

const RATE = 48_000;
const compressor = createTrackInsert("compressor", "duck");
const limiter = createTrackInsert("limiter", "limiter");
const LIMITER_SECONDS = 0.005;

const track = (id: string, inserts: TrackInserts): Track => ({ ...createMidiTrackFixture({ inserts }), id });
const lineUp = (kick: TrackInserts, bass: TrackInserts) => {
  const tracks = [track("kick", kick), track("bass", bass)];
  const mix = lineUpBrowserMix({ tracks, groups: [], sharedEffects: [], masterInserts: [] }, RATE);
  return { ...mix, heardByBass: mix.sidechainsOf("bass", bass).get("duck") };
};
const listening = withSidechain([compressor], "duck", "kick");

describe("lineUpBrowserMix", () => {
  it("has a device hear the other track at the same moment of the song as its own", () => {
    expect(lineUp([], listening).heardByBass).toEqual({ trackId: "kick", aheadSeconds: 0 });
    expect(lineUp([], [limiter, ...listening]).heardByBass?.aheadSeconds).toBeCloseTo(LIMITER_SECONDS);
    expect(lineUp([limiter], listening).heardByBass?.aheadSeconds).toBeCloseTo(-LIMITER_SECONDS);
  });

  it("holds the song back as long when a compressor starts to listen", () => {
    expect(lineUp([], listening).latencyFrames).toBe(lineUp([], [compressor]).latencyFrames);
    expect(lineUp([limiter], listening).latencyFrames).toBe(
      lineUp([], [limiter, compressor]).latencyFrames,
    );
  });

  it("has nothing to hear for a compressor that listens to no track, or to one that is gone", () => {
    expect(lineUp([], [compressor]).heardByBass).toBeUndefined();
    expect(lineUp([], withSidechain([compressor], "duck", "gone")).heardByBass).toBeUndefined();
  });
});
