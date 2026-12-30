import { describe, expect, it } from "vitest";

import { executeChatTool } from "@/lib/agent/chat-tools";
import type { ChatToolDeps } from "@/lib/agent/chat-tool-deps";
import { createPluginInsert } from "@composer/song/track-inserts";
import { trackVolumeDbToLinear } from "@composer/song/track-volume";
import { createInitialStore, DEMO_PROJECT, projectReducer } from "@composer/song";
import type { AgentToolCallName } from "@composer/assistant/agent-tools";

const DRUMS = "trk-drums";
const CHORDS = "trk-chords";

function setup() {
  let store = createInitialStore(DEMO_PROJECT);
  const deps: ChatToolDeps = {
    getStore: () => store,
    dispatch: (action) => {
      store = projectReducer(store, action);
    },
    getProjectGeneration: () => 0,
  };
  const call = (name: AgentToolCallName, input: unknown) =>
    executeChatTool(name, input, deps) as Promise<Record<string, unknown>>;
  return {
    call,
    dispatch: deps.dispatch,
    project: () => store.committed,
    undo: () => deps.dispatch({ type: "UNDO" }),
    async group() {
      const { groupId } = await call("groupTracks", { name: "Rhythm", trackIds: [DRUMS, CHORDS] });
      return groupId as string;
    },
    async reverb(...channelIds: string[]) {
      const sends = channelIds.map((channelId) => ({ channelId, amount: 0.3 }));
      const { effectId } = await call("addSharedEffect", { type: "reverb", sends });
      return effectId as string;
    },
  };
}

describe("groups from the chat", () => {
  it("groups tracks, mixes the group, and ungroups", async () => {
    const { call, project, group } = setup();
    const id = await group();
    const result = await call("mixTracks", {
      tracks: [{ trackId: id, changeVolumeDb: -6, compressor: { ratio: 4 } }],
    });
    expect(result).toMatchObject({ tracks: [{ name: "Rhythm", volumeDb: -6 }] });
    expect(project().groups).toMatchObject([{ name: "Rhythm", inserts: [{ type: "compressor", ratio: 4 }] }]);

    await call("setTrackMute", { trackId: id, mute: true });
    await call("setTrackSolo", { trackId: id, solo: true });
    expect(project().groups[0]).toMatchObject({ mute: true, solo: true });

    await call("removeGroupOrEffect", { id });
    expect(project().groups).toEqual([]);
    expect(project().tracks).toHaveLength(DEMO_PROJECT.tracks.length);
  });

  it("changes a group it names", async () => {
    const { call, project, group } = setup();
    const groupId = await group();
    await call("groupTracks", { groupId, name: "Drums", trackIds: [DRUMS] });
    expect(project().groups).toMatchObject([{ id: groupId, name: "Drums" }]);
    expect(project().tracks.filter((track) => track.groupId).map(({ id }) => id)).toEqual([DRUMS]);
  });
});

it("renames tracks and groups in one undo step", async () => {
  const { call, project, group, undo } = setup();
  const groupId = await group();
  const before = project();
  await call("renameTracks", {
    names: [
      { trackId: DRUMS, name: "808 kit" },
      { trackId: CHORDS, name: "Rhodes" },
      { trackId: groupId, name: "Band" },
    ],
  });
  const nameOf = (id: string) => project().tracks.find((track) => track.id === id)?.name;
  expect([nameOf(DRUMS), nameOf(CHORDS), project().groups[0]!.name]).toEqual(["808 kit", "Rhodes", "Band"]);
  undo();
  expect(project()).toEqual(before);
});

describe("shared effects from the chat", () => {
  it("adds one with its sends in one undo step", async () => {
    const { project, reverb, undo } = setup();
    const before = project();
    const id = await reverb(DRUMS, CHORDS);
    expect(project().sharedEffects).toMatchObject([{ id, inserts: [{ type: "reverb", wet: 1 }] }]);
    const sends = project().tracks.filter((track) => track.sends?.[id] === 0.3);
    expect(sends.map((track) => track.id).sort()).toEqual([CHORDS, DRUMS]);
    undo();
    expect(project()).toEqual(before);
  });

  it("changes its settings and what goes in, and keeps it fully wet", async () => {
    const { call, project, reverb } = setup();
    const effectId = await reverb(DRUMS);
    await call("mixTracks", {
      tracks: [
        { trackId: effectId, reverb: { decaySeconds: 3, wet: 0.2 } },
        { trackId: DRUMS, sends: [{ effectId, amount: 0 }] },
        { trackId: CHORDS, sends: [{ effectId, amount: 0.5 }] },
      ],
    });
    expect(project().sharedEffects[0]!.inserts).toMatchObject([{ decaySeconds: 3, wet: 1 }]);
    const sendsOf = (id: string) => project().tracks.find((track) => track.id === id)!.sends;
    expect([sendsOf(DRUMS), sendsOf(CHORDS)]).toEqual([{}, { [effectId]: 0.5 }]);

    await call("setTrackMute", { trackId: effectId, mute: true });
    expect(project().sharedEffects[0]!.mute).toBe(true);
    await call("removeGroupOrEffect", { id: effectId });
    expect(project().sharedEffects).toEqual([]);
  });
});

it("mixes the whole song, up to 0 dB", async () => {
  const { call, project } = setup();
  await call("mixTracks", { tracks: [{ trackId: "master", volumeDb: -3, eq: { highDb: 2 } }] });
  expect(project().masterVolume).toBeCloseTo(trackVolumeDbToLinear(-3));
  expect(project().masterInserts).toMatchObject([{ type: "eq", highDb: 2 }]);
  await call("mixTracks", { tracks: [{ trackId: "master", volumeDb: 6 }] });
  expect(project().masterVolume).toBe(1);
});

it("shows groups, shared effects and the whole mix in the overview", async () => {
  const { call, group, reverb } = setup();
  const groupId = await group();
  const effectId = await reverb(groupId);
  const overview = await call("getProjectOverview", {});
  expect(overview).toMatchObject({
    groups: [{ id: groupId, name: "Rhythm", mix: { volumeDb: 0, sends: { [effectId]: 0.3 } } }],
    sharedEffects: [{ id: effectId, name: "Shared reverb", mix: { volumeDb: -3 } }],
    master: { volumeDb: 0, effects: [] },
  });
  expect(overview.tracks).toEqual(
    expect.arrayContaining([expect.objectContaining({ id: DRUMS, groupId })]),
  );
});

it("shows plugins among the effects, without the settings that only they understand", async () => {
  const { call, dispatch } = setup();
  const plugin = { ...createPluginInsert("Kickstart", "pump"), state: "c3RhdGU=" };
  dispatch({ type: "SET_CHANNEL_INSERTS", channelId: "master", inserts: [plugin] });
  expect(await call("getProjectOverview", {})).toHaveProperty("master.effects", [
    { id: "pump", type: "plugin", name: "Kickstart", enabled: true },
  ]);
});

it.each<[string, AgentToolCallName, unknown]>([
  ["a pan on the whole mix", "mixTracks", { tracks: [{ trackId: "master", pan: 0 }] }],
  ["a send from the whole mix", "mixTracks", { tracks: [{ trackId: "master", sends: [{ effectId: "x", amount: 1 }] }] }],
  ["a send to a missing effect", "mixTracks", { tracks: [{ trackId: DRUMS, sends: [{ effectId: "x", amount: 1 }] }] }],
  ["a group of missing tracks", "groupTracks", { name: "Drums", trackIds: [DRUMS, "x"] }],
  ["renaming a missing track", "renameTracks", { names: [{ trackId: DRUMS, name: "Kit" }, { trackId: "x", name: "Bass" }] }],
  ["a missing group", "groupTracks", { groupId: "x", name: "Drums", trackIds: [DRUMS] }],
  ["an effect on the whole mix", "addSharedEffect", { type: "delay", sends: [{ channelId: "master", amount: 1 }] }],
  ["removing a track", "removeGroupOrEffect", { id: DRUMS }],
])("changes nothing for %s", async (_name, tool, input) => {
  const { call, project } = setup();
  const before = project();
  expect(await call(tool, input)).toMatchObject({ ok: false, error: expect.stringMatching(/^Nothing changed/) });
  expect(project()).toBe(before);
});
