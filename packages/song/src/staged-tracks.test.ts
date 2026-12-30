import { describe, expect, it } from "vitest";
import {
  createEmptyAudioTrack,
  createEmptyMidiTrack,
  findTrack,
  projectPlaybackContentLoadKey,
  projectPlaybackMixLoadKey,
  resolveProject,
} from "./helpers";
import { createInitialStore, projectReducer } from "./store";
import { createTrackInsert } from "./track-inserts";
import type { ProjectPatch, ProjectStore, StoreAction } from "./types";

const pads = { ...createEmptyAudioTrack("Pads"), id: "trk-pads" };
const keys = { ...createEmptyMidiTrack("Keys"), id: "trk-keys" };

/** The demo song while the chat is still adding tracks to it. */
function storeWithStagedTracks(...patches: ProjectPatch[]): ProjectStore {
  return run(createInitialStore(), {
    type: "START_PREVIEW",
    transaction: {
      takes: [
        {
          id: "take",
          name: "Layers",
          patches: [
            { type: "addAudioTrack", track: pads },
            { type: "addMidiTrack", track: keys },
            ...patches,
          ],
        },
      ],
      activeTakeId: "take",
    },
  });
}

const run = (store: ProjectStore, ...actions: StoreAction[]) =>
  actions.reduce(projectReducer, store);

const track = (store: ProjectStore, id: string) => findTrack(resolveProject(store), id);

describe("tracks that the chat has staged", () => {
  it.each<[string, StoreAction, object]>([
    ["mute", { type: "SET_TRACK_MUTE", trackIds: [pads.id], mute: true }, { mute: true }],
    ["solo", { type: "SET_CHANNEL_SOLO", channelIds: [pads.id], solo: true }, { solo: true }],
    ["volume", { type: "SET_TRACK_VOLUME", trackId: pads.id, volume: 0.5 }, { volume: 0.5 }],
    ["pan", { type: "SET_TRACK_PAN", trackId: pads.id, pan: -0.5 }, { pan: -0.5 }],
    ["name", { type: "RENAME_TRACK", trackId: pads.id, name: "Air" }, { name: "Air" }],
    [
      "devices",
      { type: "SET_CHANNEL_INSERTS", channelId: pads.id, inserts: [createTrackInsert("reverb")] },
      { inserts: [expect.objectContaining({ type: "reverb" })] },
    ],
    [
      "sends",
      { type: "SET_SEND", channelId: pads.id, effectId: "fx", amount: 0.4 },
      { sends: { fx: 0.4 } },
    ],
  ])("take a new %s at once and keep it when the turn ends", (_name, action, expected) => {
    const staged = storeWithStagedTracks();
    const edited = run(staged, action);
    expect(track(edited, pads.id)).toMatchObject(expected);
    // It belongs to the chat's own undo step.
    expect(edited.past).toBe(staged.past);
    expect(edited.contentRevision).toBe(staged.contentRevision);

    const applied = run(edited, { type: "APPLY_PREVIEW" });
    expect(findTrack(applied.committed, pads.id)).toMatchObject(expected);
  });

  it("take automation and a new instrument", () => {
    const store = run(
      storeWithStagedTracks(),
      {
        type: "UPSERT_TRACK_AUTOMATION_POINT",
        channelId: pads.id,
        target: "track.volume",
        point: { id: "point", beat: 4, value: 0.5 },
      },
      { type: "SET_TRACK_INSTRUMENT", trackId: keys.id, instrumentId: "warm-pad" },
    );
    expect(JSON.stringify(track(store, pads.id)?.automation)).toContain('"beat":4');
    expect(track(store, keys.id)).toMatchObject({ instrumentId: "warm-pad" });
  });

  it("share solo with the tracks of the song", () => {
    const solo = (...channelIds: string[]): StoreAction => ({
      type: "SET_CHANNEL_SOLO",
      channelIds,
      solo: true,
    });
    const soloed = (store: ProjectStore) =>
      resolveProject(store).tracks.flatMap(({ id, solo: isSoloed }) => (isSoloed ? [id] : []));

    let store = run(storeWithStagedTracks(), solo("trk-drums"));
    expect(soloed(store)).toEqual(["trk-drums"]);
    store = run(store, solo(pads.id));
    expect(soloed(store).sort()).toEqual([pads.id, "trk-drums"].sort());
    store = run(storeWithStagedTracks(), solo("trk-drums", pads.id));
    expect(soloed(store).sort()).toEqual([pads.id, "trk-drums"].sort());
  });

  it("mute together with the tracks of the song, in one undo step", () => {
    const staged = storeWithStagedTracks();
    const muted = run(staged, {
      type: "SET_TRACK_MUTE",
      trackIds: [pads.id, "trk-drums"],
      mute: true,
    });
    expect(track(muted, pads.id)?.mute).toBe(true);
    expect(track(muted, "trk-drums")?.mute).toBe(true);
    expect(muted.past).toHaveLength(staged.past.length + 1);
  });

  it("can be unmuted after the chat muted them or a track of the song", () => {
    const store = run(
      storeWithStagedTracks(
        { type: "setTrackMute", trackId: pads.id, mute: true },
        { type: "setTrackMute", trackId: "trk-drums", mute: true },
      ),
      { type: "SET_TRACK_MUTE", trackIds: [pads.id], mute: false },
      { type: "SET_TRACK_MUTE", trackIds: ["trk-drums"], mute: false },
    );
    expect(track(store, pads.id)?.mute).toBe(false);
    expect(track(store, "trk-drums")?.mute).toBe(false);
  });

  it("are heard with their new mix, without loading the song again", () => {
    const staged = storeWithStagedTracks();
    const muted = run(staged, { type: "SET_TRACK_MUTE", trackIds: [pads.id], mute: true });
    expect(projectPlaybackMixLoadKey(muted)).not.toBe(projectPlaybackMixLoadKey(staged));
    expect(projectPlaybackContentLoadKey(muted)).toBe(projectPlaybackContentLoadKey(staged));
  });

  it.each<[string, StoreAction[]]>([
    ["undo", [{ type: "UNDO" }]],
    ["redo", [{ type: "UNDO" }, { type: "REDO" }]],
    ["deleting another track", [{ type: "REMOVE_TRACKS", trackIds: ["trk-drums"] }]],
  ])("survive %s, and go with one undo after the turn", (_name, actions) => {
    const working = run(storeWithStagedTracks(), { type: "SET_TEMPO", tempo: 90 });
    const edited = run(working, ...actions);
    expect(track(edited, pads.id)).toBeDefined();

    const applied = run(edited, { type: "APPLY_PREVIEW" });
    expect(findTrack(applied.committed, pads.id)).toBeDefined();
    const undone = run(applied, { type: "UNDO" });
    expect(undone.committed).toEqual(edited.committed);
  });
});
