import { createSharedEffect, EMPTY_PROJECT, projectReducer, createInitialStore } from "@composer/song";
import { describe, expect, it } from "vitest";
import { createMidiTrackFixture } from "@/components/editor/track-list/track-insert-test-fixtures";
import { mixerStrips, soloedChannelIds } from "./mixer-strips";

const track = (id: string) => ({ ...createMidiTrackFixture({ inserts: [] }), id, name: id });
let store = createInitialStore({
  ...EMPTY_PROJECT,
  tracks: [track("bass"), track("piano"), track("pad")],
  sharedEffects: [{ ...createSharedEffect("reverb", []), id: "room", name: "room" }],
});
store = projectReducer(store, {
  type: "SAVE_TRACK_GROUP",
  group: { id: "keys", name: "keys" },
  trackIds: ["piano", "pad"],
});
const project = store.committed;
const names = (song: typeof project) => mixerStrips(song).map(({ channel }) => channel.name);

describe("mixerStrips", () => {
  it("follows the track list and ends with the whole mix", () => {
    expect(names(project)).toEqual(["bass", "keys", "piano", "pad", "room", "Master"]);
    const joined = mixerStrips(project).map(({ groupColor }) => groupColor !== undefined);
    expect(joined).toEqual([false, true, true, true, false, false]);
  });

  it("leaves out the tracks of a folded group", () => {
    const groups = project.groups.map((group) => ({ ...group, collapsed: true }));
    expect(names({ ...project, groups })).toEqual(["bass", "keys", "room", "Master"]);
  });

  it("knows what a solo silences", () => {
    const tracks = project.tracks.map((each) => ({ ...each, solo: each.id === "piano" }));
    const soloed = { ...project, tracks };
    expect(soloedChannelIds(soloed)).toEqual(["piano"]);
    const silent = mixerStrips(soloed).filter(({ isAudible }) => !isAudible);
    expect(silent.map(({ channel }) => channel.name)).toEqual(["bass", "pad"]);
  });
});
