import { describe, expect, it } from "vitest";
import type { Track } from "@/lib/project";
import { isTrackAudible } from "./track-audible";

function track(overrides: Partial<Track> & Pick<Track, "id">): Track {
  return {
    id: overrides.id,
    name: overrides.name ?? overrides.id,
    mute: overrides.mute ?? false,
    solo: overrides.solo ?? false,
    volume: overrides.volume ?? 0.8,
    locked: overrides.locked ?? false,
    kind: overrides.kind ?? "midi",
    clips: overrides.clips ?? [],
  } as Track;
}

describe("isTrackAudible", () => {
  it("is audible when no solo is active and track is not muted", () => {
    const tracks = [track({ id: "a" }), track({ id: "b", mute: true })];
    expect(isTrackAudible(tracks[0]!, tracks)).toBe(true);
    expect(isTrackAudible(tracks[1]!, tracks)).toBe(false);
  });

  it("allows every soloed track even when its mute state is set", () => {
    const tracks = [
      track({ id: "a", solo: true }),
      track({ id: "b" }),
      track({ id: "c", solo: true, mute: true }),
    ];
    expect(isTrackAudible(tracks[0]!, tracks)).toBe(true);
    expect(isTrackAudible(tracks[1]!, tracks)).toBe(false);
    expect(isTrackAudible(tracks[2]!, tracks)).toBe(true);
  });

  it("restores mute behavior after solo is turned off", () => {
    const mutedTrack = track({ id: "a", solo: true, mute: true });
    const otherTrack = track({ id: "b" });

    expect(isTrackAudible(mutedTrack, [mutedTrack, otherTrack])).toBe(true);

    const noLongerSoloed = { ...mutedTrack, solo: false };
    expect(isTrackAudible(noLongerSoloed, [noLongerSoloed, otherTrack])).toBe(
      false,
    );
  });
});
