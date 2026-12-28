import { describe, expect, it } from "vitest";
import { MASTER_CHANNEL_ID } from "./mix-channels";
import { EMPTY_PROJECT } from "./empty";
import { fadeOutSong } from "./fade-out";
import { createEmptyMidiTrack } from "./helpers";
import { createInitialStore, projectReducer } from "./store";
import type { TrackAutomation } from "./track-automation";
import type { Project } from "./types";

/** A song in 4/4 with one clip of this many bars. */
function song(bars: number, overrides: Partial<Project> = {}): Project {
  const track = createEmptyMidiTrack("Keys");
  const clip = {
    id: "clip",
    trackId: track.id,
    name: "clip",
    startBeat: 0,
    durationBeats: bars * 4,
    notes: [],
    locked: false,
  };
  return { ...EMPTY_PROJECT, lengthBars: 64, tracks: [{ ...track, clips: [clip] }], ...overrides };
}

const pointsOf = (automation: TrackAutomation | null) =>
  automation?.map(({ target, points }) => [target, points.map(({ beat, value }) => [beat, value])]);

describe("fadeOutSong", () => {
  it.each([
    [40, 32 * 4],
    [16, 12 * 4],
    [2, 4],
    [1, 0],
    [15.5, 12 * 4],
  ])("ends a song of %d bars in silence", (bars, startBeat) => {
    const faded = fadeOutSong(song(bars, { masterVolume: 0.8 }));
    expect(pointsOf(faded)).toEqual([["master.volume", [[startBeat, 0.8], [Math.ceil(bars) * 4, 0]]]]);
  });

  it("moves an earlier fade-out to the new end", () => {
    const masterAutomation = fadeOutSong(song(16)) ?? [];
    const points = pointsOf(fadeOutSong(song(40, { masterAutomation })))?.[0]?.[1];
    const volume = EMPTY_PROJECT.masterVolume;
    expect(points).toEqual([[48, volume], [128, volume], [160, 0]]);
  });

  it("has nothing to do in an empty song", () => {
    expect(fadeOutSong(EMPTY_PROJECT)).toBeNull();
  });

  it("starts at the fader after it moves, also from the bottom", () => {
    const project = song(16, { masterVolume: 0.8 });
    let store = createInitialStore({ ...project, masterAutomation: fadeOutSong(project) ?? [] });
    for (const volume of [0.5, 0, 0.6]) {
      store = projectReducer(store, { type: "SET_MASTER_VOLUME", volume });
      expect(pointsOf(store.committed.masterAutomation)?.[0]?.[1]).toEqual([[48, volume], [64, 0]]);
    }
  });
});

it("draws, clears and undoes curves on a group and on the whole mix", () => {
  const group = {
    id: "grp",
    name: "Drums",
    mute: false,
    solo: false,
    volume: 1,
    inserts: [],
    automation: [],
    colorSlot: 0,
    collapsed: false,
  };
  const plain = song(4);
  const tracks = plain.tracks.map((track) => ({ ...track, groupId: "grp" }));
  const start = createInitialStore({ ...plain, tracks, groups: [group] });
  const point = { id: "p", beat: 4, value: 0.5 };
  for (const [channelId, target] of [["grp", "track.volume"], [MASTER_CHANNEL_ID, "master.volume"]] as const) {
    const curves = ({ committed }: typeof start) =>
      channelId === "grp" ? committed.groups[0]!.automation : committed.masterAutomation;
    const drawn = projectReducer(start, { type: "UPSERT_TRACK_AUTOMATION_POINT", channelId, target, point });
    expect(curves(drawn)).toMatchObject([{ target, points: [point] }]);
    expect(curves(projectReducer(drawn, { type: "UNDO" }))).toEqual([]);
    expect(curves(projectReducer(drawn, { type: "CLEAR_TRACK_AUTOMATION_LANE", channelId, target }))).toEqual([]);
    expect(projectReducer(start, { type: "UPSERT_TRACK_AUTOMATION_POINT", channelId, target: "track.pan", point })).toBe(start);
  }
});
