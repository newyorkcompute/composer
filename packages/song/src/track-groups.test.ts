import { describe, expect, it } from "vitest";
import { createTrackInsert } from "./track-inserts";
import {
  createEmptyAudioTrack,
  EMPTY_PROJECT,
  createInitialStore,
  projectPlaybackMixLoadKey,
  projectReducer,
  type ProjectStore,
  type StoreAction,
} from "./index";

const start = createInitialStore({
  ...EMPTY_PROJECT,
  tracks: ["kick", "bass", "snare"].map((id) => ({ ...createEmptyAudioTrack(id), id })),
});
const run = (store: ProjectStore, ...actions: StoreAction[]) => actions.reduce(projectReducer, store);
const makeDrums: StoreAction = {
  type: "SAVE_TRACK_GROUP",
  group: { id: "drums", name: " Drums " },
  trackIds: ["kick", "snare"],
};
const members = ({ committed }: ProjectStore) =>
  committed.tracks.map(({ id, groupId }) => (groupId ? `${groupId}/${id}` : id));

describe("track groups", () => {
  it("brings the chosen tracks together, in one undo step", () => {
    const grouped = run(start, makeDrums);
    expect(members(grouped)).toEqual(["drums/kick", "drums/snare", "bass"]);
    expect(grouped.committed.groups).toMatchObject([{ name: "Drums", volume: 1 }]);
    expect(members(run(grouped, { type: "UNDO" }))).toEqual(["kick", "bass", "snare"]);
  });

  it("changes the tracks of a group and keeps its devices", () => {
    const inserts = [createTrackInsert("filter")];
    const edited = run(
      start,
      makeDrums,
      { type: "SET_CHANNEL_INSERTS", channelId: "drums", inserts },
      { type: "SAVE_TRACK_GROUP", group: { id: "drums", name: "Low" }, trackIds: ["kick", "bass"] },
    );
    expect(members(edited)).toEqual(["drums/kick", "drums/bass", "snare"]);
    expect(edited.committed.groups).toMatchObject([{ name: "Low", inserts }]);
  });

  it("is a change to the mix when a track joins without moving", () => {
    const [before, after] = [["kick"], ["kick", "bass"]].map((trackIds) =>
      run(start, { type: "SAVE_TRACK_GROUP", group: { id: "low", name: "Low" }, trackIds }),
    );
    expect(projectPlaybackMixLoadKey(after!)).not.toBe(projectPlaybackMixLoadKey(before!));
  });

  it("drops a group once its tracks are gone", () => {
    const left = run(start, makeDrums, { type: "REMOVE_TRACKS", trackIds: ["kick", "snare"] });
    expect(left.committed.groups).toEqual([]);
  });

  it("ungroups without moving the tracks", () => {
    const ungrouped = run(start, makeDrums, { type: "UNGROUP_TRACKS", groupId: "drums" });
    expect(members(ungrouped)).toEqual(["kick", "snare", "bass"]);
    expect(ungrouped.committed.groups).toEqual([]);
  });

  it("solos several tracks and groups together, and unsolos one of them", () => {
    const solo = (channelId: string, isOn: boolean): StoreAction => ({
      type: "SET_CHANNEL_SOLO",
      channelIds: [channelId],
      solo: isOn,
    });
    const soloed = ({ committed: { tracks, groups } }: ProjectStore) =>
      [...tracks, ...groups].flatMap((channel) => (channel.solo ? [channel.id] : []));

    const all = run(start, makeDrums, solo("bass", true), solo("kick", true), solo("drums", true));
    expect(soloed(all)).toEqual(["kick", "bass", "drums"]);
    expect(soloed(run(all, solo("bass", false)))).toEqual(["kick", "drums"]);
    expect(soloed(run(all, { type: "UNDO" }))).toEqual(["kick", "bass"]);
  });

  it("folds without an undo step, and stays folded when an edit is undone", () => {
    const edited = run(start, makeDrums, {
      type: "UPDATE_TRACK_GROUP",
      groupId: "drums",
      changes: { mute: true },
    });
    const folded = run(edited, { type: "SET_GROUP_COLLAPSED", groupId: "drums", collapsed: true });
    expect(folded.past).toHaveLength(edited.past.length);
    expect(run(folded, { type: "UNDO" }).committed.groups).toMatchObject([
      { mute: false, collapsed: true },
    ]);
  });
});
