import { describe, expect, it } from "vitest";
import { createTrackInsert } from "@composer/desktop/shared/track-inserts";
import {
  createEmptyAudioTrack,
  createInitialStore,
  createSharedEffect,
  duplicateTrack,
  EMPTY_PROJECT,
  projectPlaybackMixLoadKey,
  projectReducer,
  sendersOf,
  type ProjectStore,
  type StoreAction,
} from "./index";

const reverb = { ...createSharedEffect("reverb", []), id: "reverb" };
const run = (store: ProjectStore, ...actions: StoreAction[]) => actions.reduce(projectReducer, store);
const send = (channelId: string, amount: number): StoreAction => ({
  type: "SET_SEND",
  channelId,
  effectId: "reverb",
  amount,
});
/** Kick in Drums, then Bass, with a shared reverb. */
const start = run(
  createInitialStore({
    ...EMPTY_PROJECT,
    tracks: ["kick", "bass"].map((id) => ({ ...createEmptyAudioTrack(id), id })),
  }),
  { type: "SAVE_TRACK_GROUP", group: { id: "drums", name: "Drums" }, trackIds: ["kick"] },
  { type: "ADD_SHARED_EFFECT", effect: reverb },
);
const sends = ({ committed }: ProjectStore) =>
  sendersOf(committed).map(({ id, sends: amounts }) => [id, amounts?.reverb]);

describe("shared effects", () => {
  it("numbers the names and starts fully wet", () => {
    expect(reverb).toMatchObject({ name: "Shared reverb", inserts: [{ type: "reverb", wet: 1 }] });
    expect(createSharedEffect("reverb", [reverb]).name).toBe("Shared reverb 2");
  });

  it("takes some of a track or a whole group", () => {
    const mixed = run(start, send("bass", 0.4), send("drums", 2));
    expect(sends(mixed)).toEqual([["drums", 1], ["kick", undefined], ["bass", 0.4]]);
    expect(projectPlaybackMixLoadKey(mixed)).not.toBe(projectPlaybackMixLoadKey(start));
    expect(run(mixed, send("bass", 0)).committed.tracks[1]!.sends).toEqual({});
  });

  it("stays fully wet when its devices change", () => {
    const inserts = [createTrackInsert("filter"), { ...createTrackInsert("delay"), wet: 0.2 }];
    const edited = run(start, { type: "SET_CHANNEL_INSERTS", channelId: "reverb", inserts });
    expect(edited.committed.sharedEffects[0]!.inserts).toMatchObject([
      { type: "filter" },
      { type: "delay", wet: 1 },
    ]);
  });

  it("is removed with everything that goes into it, in one undo step", () => {
    const mixed = run(start, send("bass", 0.4), send("drums", 0.2));
    const removed = run(mixed, { type: "REMOVE_SHARED_EFFECT", effectId: "reverb" });
    expect(removed.committed.sharedEffects).toEqual([]);
    expect(sends(removed).every(([, amount]) => amount === undefined)).toBe(true);
    expect(sends(run(removed, { type: "UNDO" }))).toEqual(sends(mixed));
  });

  it("goes along when a track is duplicated", () => {
    const [, bass] = run(start, send("bass", 0.4)).committed.tracks;
    expect(duplicateTrack(bass!, { includeContent: false }).sends).toEqual({ reverb: 0.4 });
  });
});
