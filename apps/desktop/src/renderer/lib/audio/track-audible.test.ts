import { describe, expect, it } from "vitest";
import type { Track, TrackGroup } from "@composer/song";
import { isGroupAudible, isTrackAudible } from "./track-audible";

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
    groupId: overrides.groupId,
  } as Track;
}

function project(tracks: Track[], groups: TrackGroup[] = []) {
  return { tracks, groups };
}

describe("isTrackAudible", () => {
  it("is audible when no solo is active and track is not muted", () => {
    const tracks = [track({ id: "a" }), track({ id: "b", mute: true })];
    expect(isTrackAudible(tracks[0]!, project(tracks))).toBe(true);
    expect(isTrackAudible(tracks[1]!, project(tracks))).toBe(false);
  });

  it("allows every soloed track even when its mute state is set", () => {
    const tracks = [
      track({ id: "a", solo: true }),
      track({ id: "b" }),
      track({ id: "c", solo: true, mute: true }),
    ];
    expect(isTrackAudible(tracks[0]!, project(tracks))).toBe(true);
    expect(isTrackAudible(tracks[1]!, project(tracks))).toBe(false);
    expect(isTrackAudible(tracks[2]!, project(tracks))).toBe(true);
  });

  it("restores mute behavior after solo is turned off", () => {
    const mutedTrack = track({ id: "a", solo: true, mute: true });
    const otherTrack = track({ id: "b" });

    expect(isTrackAudible(mutedTrack, project([mutedTrack, otherTrack]))).toBe(true);

    const noLongerSoloed = { ...mutedTrack, solo: false };
    expect(isTrackAudible(noLongerSoloed, project([noLongerSoloed, otherTrack]))).toBe(
      false,
    );
  });
});

describe("track groups", () => {
  const drums: TrackGroup = {
    id: "drums",
    name: "Drums",
    mute: false,
    solo: false,
    volume: 1,
    inserts: [],
    colorSlot: 0,
    collapsed: false,
  };
  const kick = track({ id: "kick", groupId: "drums" });
  const snare = track({ id: "snare", groupId: "drums" });
  const bass = track({ id: "bass" });
  const heard = (tracks: Track[], group: TrackGroup) =>
    tracks.flatMap((t) => (isTrackAudible(t, project(tracks, [group])) ? [t.id] : []));

  it("mutes the tracks of a muted group", () => {
    expect(heard([kick, snare, bass], { ...drums, mute: true })).toEqual(["bass"]);
  });

  it("plays only the tracks of a soloed group", () => {
    expect(heard([kick, snare, bass], { ...drums, solo: true })).toEqual(["kick", "snare"]);
  });

  it("plays only the soloed track of a group", () => {
    const tracks = [{ ...kick, solo: true }, snare, bass];
    expect(heard(tracks, drums)).toEqual(["kick"]);
    expect(isGroupAudible(drums, project(tracks, [drums]))).toBe(true);
  });

  it("is silent as a group when another track is soloed", () => {
    expect(isGroupAudible(drums, project([kick, snare, { ...bass, solo: true }], [drums]))).toBe(
      false,
    );
  });
});
