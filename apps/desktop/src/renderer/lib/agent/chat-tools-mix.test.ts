import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { executeChatTool } from "@/lib/agent/chat-tools";
import { plugins } from "@/lib/audio/plugins";
import type { ChatToolDeps } from "@/lib/agent/chat-tool-deps";
import { trackVolumeDbToLinear } from "@composer/song/track-volume";
import { DEMO_PROJECT, type Track, type TrackAutomationLane } from "@composer/song";
import { createInitialStore, projectReducer } from "@composer/song/store";
import { AGENT_TOOL_DEFINITIONS } from "@composer/assistant/agent-tools";
import { createPluginInsert, createTrackInsert } from "@composer/song/track-inserts";

const { countFeature } = vi.hoisted(() => ({ countFeature: vi.fn() }));
vi.mock("@/lib/count-feature", () => ({ countFeature }));

const DRUMS = "trk-drums";
const CHORDS = "trk-chords";

function setup(drums: Partial<Pick<Track, "locked" | "automation" | "volume" | "inserts">> = {}) {
  let store = createInitialStore({
    ...DEMO_PROJECT,
    tracks: DEMO_PROJECT.tracks.map((track) =>
      track.id === DRUMS ? { ...track, volume: 1, ...drums } : track,
    ),
  });
  const deps: ChatToolDeps = {
    getStore: () => store,
    dispatch: (action) => {
      store = projectReducer(store, action);
    },
    getProjectGeneration: () => 0,
  };
  return {
    deps,
    mix: (...tracks: unknown[]) => executeChatTool("mixTracks", { tracks }, deps),
    track: (id = DRUMS) => store.committed.tracks.find((track) => track.id === id)!,
    store: () => store,
  };
}

function curve(target: TrackAutomationLane["target"], ...values: number[]): TrackAutomationLane {
  return {
    target,
    enabled: true,
    interpolation: "linear",
    points: values.map((value, index) => ({ id: `ap-${index}`, beat: index * 4, value })),
  };
}

describe("mixTracks with the user's own effects", () => {
  const duck = createPluginInsert("Kickstart", "duck");
  beforeEach(() =>
    plugins.setAvailable([
      { name: "Kickstart", path: "/Kickstart.vst3", kind: "effect" },
      { name: "Serum", path: "/Serum.vst3", kind: "instrument" },
    ]),
  );
  afterEach(() => {
    plugins.setAvailable([]);
    countFeature.mockReset();
  });

  it("adds one that listens to another track, on a track or the whole mix", async () => {
    const { mix, track, store } = setup();
    const before = store().committed;
    const plugin = { name: "Kickstart", sidechainTrackId: DRUMS };
    const result = await mix(
      { trackId: CHORDS, plugin: { ...plugin, position: 1 } },
      { trackId: "master", plugin },
    );
    expect(countFeature).toHaveBeenCalledExactlyOnceWith("effect plugin");
    const [first] = track(CHORDS).inserts;
    expect(first).toMatchObject({ type: "plugin", bypass: false, ...plugin });
    expect(store().committed.masterInserts.at(-1)).toMatchObject(plugin);
    // The id is for setPluginSettings.
    expect(result).toMatchObject({ ok: true, tracks: [{ effects: [{ id: first!.id, enabled: true, ...plugin }] }, {}] });
    expect(projectReducer(store(), { type: "UNDO" }).committed.tracks).toEqual(before.tracks);
  });

  it("changes the one that is there, with its settings kept", async () => {
    const { mix, track } = setup({ inserts: [{ ...duck, state: "c3RhdGU=", sidechainTrackId: CHORDS }] });
    await mix({ trackId: DRUMS, plugin: { name: "Kickstart", enabled: false } });
    expect(track().inserts).toEqual([{ ...duck, state: "c3RhdGU=", sidechainTrackId: CHORDS, bypass: true }]);
    await mix({ trackId: DRUMS, plugin: { name: "Kickstart", sidechainTrackId: null } });
    expect(track().inserts).toEqual([{ ...duck, state: "c3RhdGU=" }]);
    expect(countFeature).not.toHaveBeenCalled();
    await mix({ trackId: DRUMS, plugin: { name: "Kickstart", addAnother: true } });
    expect(countFeature).toHaveBeenCalledOnce();
    expect(track().inserts).toHaveLength(2);
    await mix({ trackId: DRUMS, removeEffects: ["duck"] });
    expect(track().inserts).toHaveLength(1);
  });

  it.each([
    ["isn't installed", { name: "Kickstat" }, /Available: Kickstart\./],
    ["is an instrument", { name: "Serum" }, /no effect plugin called "Serum"/],
    ["would hear itself", { name: "Kickstart", sidechainTrackId: DRUMS }, /can't listen/],
    ["would listen to nothing", { name: "Kickstart", sidechainTrackId: "gone" }, /can't listen/],
    ["isn't there", { name: "Kickstart", id: "gone" }, /no Kickstart with id gone/],
  ])("changes nothing for a plugin that %s", async (_, plugin, error) => {
    const { mix, store } = setup();
    const before = store();
    expect(await mix({ trackId: DRUMS, plugin })).toMatchObject({ ok: false, error: expect.stringMatching(error) });
    expect(store()).toBe(before);
  });
});

describe("mixTracks", () => {
  it("has a compressor listen to another track, and stop again", async () => {
    const { mix, track } = setup({ inserts: [] });
    const compressor = () => track().inserts[0];
    const change = (settings: object) => mix({ trackId: DRUMS, compressor: settings });
    expect(await change({ thresholdDb: -30, sidechainTrackId: CHORDS })).toMatchObject({
      ok: true,
      tracks: [{ effects: [{ sidechainTrackId: CHORDS }] }],
    });
    await change({ ratio: 8 });
    expect(compressor()).toMatchObject({ thresholdDb: -30, ratio: 8, sidechainTrackId: CHORDS });

    for (const sidechainTrackId of [DRUMS, "gone"]) {
      expect(await change({ sidechainTrackId })).toMatchObject({
        ok: false,
        error: expect.stringMatching(/can't listen/),
      });
    }
    await change({ sidechainTrackId: null });
    expect(compressor()).toMatchObject({ thresholdDb: -30, ratio: 8 });
    expect(compressor()).toHaveProperty("sidechainTrackId", undefined);
  });

  it("turns a track down and leaves the rest of its mix alone", async () => {
    const { mix, track } = setup();
    const before = track();
    const result = await mix({ trackId: DRUMS, changeVolumeDb: -6 });

    expect(result).toMatchObject({ ok: true, tracks: [{ id: DRUMS, volumeDb: -6 }] });
    expect(track()).toEqual({ ...before, volume: expect.closeTo(0.501, 3) });
  });

  it("reverts every track of one request with one undo", async () => {
    const { deps, mix, track, store } = setup();
    const before = store().committed.tracks;
    await mix(
      { trackId: DRUMS, volumeDb: -3, pan: -0.25 },
      { trackId: CHORDS, reverb: { wet: 0.4 } },
    );
    expect(track().volume).toBeCloseTo(trackVolumeDbToLinear(-3));
    expect(track().pan).toBe(-0.25);
    expect(track(CHORDS).inserts).toMatchObject([{ type: "reverb", bypass: false, wet: 0.4 }]);

    deps.dispatch({ type: "UNDO" });
    expect(store().committed.tracks).toEqual(before);
  });

  it("turns an effect off and keeps its settings", async () => {
    const { mix, track } = setup();
    await mix({ trackId: DRUMS, eq: { lowDb: 4 } });
    const result = await mix({ trackId: DRUMS, eq: { enabled: false } });
    expect(track().inserts).toMatchObject([{ type: "eq", bypass: true, lowDb: 4 }]);
    expect(result).toMatchObject({ tracks: [{ effects: [{ type: "eq", enabled: false, lowDb: 4 }] }] });
  });

  it("changes the first effect of a kind, or the one it names", async () => {
    const first = createTrackInsert("eq", "first");
    const second = createTrackInsert("eq", "second");
    const { mix, track } = setup({ inserts: [first, second] });
    await mix({ trackId: DRUMS, eq: { lowDb: 2 } });
    await mix({ trackId: DRUMS, eq: { id: "second", lowDb: 5 } });
    expect(track().inserts).toEqual([
      { ...first, lowDb: 2 },
      { ...second, lowDb: 5 },
    ]);
  });

  it("adds a second effect of a kind, where it is asked to", async () => {
    const first = createTrackInsert("eq", "first");
    const { mix, track } = setup({ inserts: [first, createTrackInsert("reverb", "room")] });
    await mix({ trackId: DRUMS, eq: { addAnother: true, position: 2, highDb: 3 } });
    expect(track().inserts).toMatchObject([
      first,
      { type: "eq", highDb: 3, bypass: false },
      { id: "room" },
    ]);
  });

  it("moves an effect without switching it on or off", async () => {
    const off = { ...createTrackInsert("eq", "tone"), bypass: true };
    const room = createTrackInsert("reverb", "room");
    const { mix, track } = setup({ inserts: [room, off] });
    await mix({ trackId: DRUMS, eq: { position: 1 } });
    expect(track().inserts).toEqual([off, room]);
  });

  it("swaps an effect for another and drops the curve of the old one", async () => {
    const { mix, track, deps, store } = setup({
      inserts: [createTrackInsert("filter", "sweep"), createTrackInsert("eq", "tone")],
      automation: [curve("insert:filter:highCutHz:sweep", 500), curve("track.pan", 0.5)],
    });
    const before = store().committed.tracks;
    const result = await mix({
      trackId: DRUMS,
      removeEffects: ["sweep"],
      filter: { highCutHz: 900 },
    });
    expect(result).toMatchObject({ ok: true, tracks: [{ automation: [{ setting: "pan" }] }] });
    expect(track().inserts).toMatchObject([{ id: "tone" }, { type: "filter", highCutHz: 900 }]);
    deps.dispatch({ type: "UNDO" });
    expect(store().committed.tracks).toEqual(before);
  });

  it("moves a volume curve with the fader", async () => {
    const { mix, track } = setup({ automation: [curve("track.volume", 1, 0.5)] });
    await mix({ trackId: DRUMS, changeVolumeDb: -20 });
    expect(track().volume).toBeCloseTo(0.1);
    expect(track().automation[0]!.points.map(({ value }) => value)).toEqual([
      expect.closeTo(0.1),
      expect.closeTo(0.05),
    ]);
  });

  it("keeps the shape of a curve that has little room to get louder", async () => {
    const { mix, track } = setup({ automation: [curve("track.volume", 1.6, 0.4)] });
    await mix({ trackId: DRUMS, changeVolumeDb: 20 });
    const [loud, quiet] = track().automation[0]!.points.map(({ value }) => value);
    expect(loud).toBeCloseTo(trackVolumeDbToLinear(6));
    expect(loud! / quiet!).toBeCloseTo(4);
    expect(track().volume / loud!).toBeCloseTo(1 / 1.6);
  });

  it("ignores a curve that is turned off", async () => {
    const off = { ...curve("track.volume", 2), enabled: false };
    const { mix, track } = setup({ locked: true, automation: [off] });
    await mix({ trackId: DRUMS, changeVolumeDb: 3 });
    expect(track().volume).toBeCloseTo(trackVolumeDbToLinear(3));
    expect(track().automation).toEqual([off]);
  });

  it("stops at the loudest fader level and reports it", async () => {
    const { mix } = setup();
    expect(await mix({ trackId: DRUMS, changeVolumeDb: 20 })).toMatchObject({
      tracks: [{ volumeDb: 6 }],
    });
  });

  it.each([
    ["an unknown track", {}, { trackId: "missing", pan: 0 }, /not found/],
    ["removing an unknown effect", {}, { trackId: DRUMS, removeEffects: ["gone"] }, /id gone/],
    [
      "removing effects from a locked track",
      { locked: true, inserts: [createTrackInsert("eq", "tone")] },
      { trackId: DRUMS, removeEffects: ["tone"] },
      /locked/,
    ],
    ["an unknown effect id", {}, { trackId: DRUMS, eq: { id: "missing" } }, /no eq with id missing/],
    [
      "one effect too many",
      { inserts: Array.from({ length: 16 }, (_, index) => createTrackInsert("eq", `${index}`)) },
      { trackId: DRUMS, reverb: { wet: 0.3 } },
      /already has 16/,
    ],
    ["effects on a locked track", { locked: true }, { trackId: DRUMS, eq: { lowDb: 1 } }, /locked/],
    [
      "a volume curve on a locked track",
      { locked: true, automation: [curve("track.volume", 1)] },
      { trackId: DRUMS, changeVolumeDb: -3 },
      /locked/,
    ],
    [
      "a level that a curve would override",
      { automation: [curve("track.volume", 1)] },
      { trackId: DRUMS, volumeDb: -3 },
      /changeVolumeDb/,
    ],
    [
      "a pan that a curve would override",
      { automation: [curve("track.pan", 1)] },
      { trackId: DRUMS, pan: 0 },
      /automation/i,
    ],
    [
      "an effect setting that a curve would override",
      {
        inserts: [createTrackInsert("filter", "sweep")],
        automation: [curve("insert:filter:highCutHz:sweep", 500)],
      },
      { trackId: DRUMS, filter: { highCutHz: 900 } },
      /Automation controls "Filter: High cut"/,
    ],
  ])("changes nothing at all for %s", async (_name, drums, change, error) => {
    const { mix, store } = setup(drums);
    const before = store();
    const result = await mix({ trackId: CHORDS, pan: 0.5 }, change);
    expect(result).toMatchObject({ ok: false, error: expect.stringMatching(error) });
    expect(store()).toBe(before);
  });

  it("changes the settings beside one that a curve moves, and says what the curve moves", async () => {
    const target = "insert:filter:highCutHz:sweep" as const;
    const { mix, track } = setup({
      inserts: [createTrackInsert("filter", "sweep")],
      automation: [curve(target, 500)],
    });
    const result = await mix({ trackId: DRUMS, filter: { lowCutHz: 90 } });
    expect(result).toMatchObject({ ok: true, tracks: [{ automation: [{ setting: "filter.highCutHz", effectId: "sweep" }] }] });
    expect(track().inserts).toMatchObject([{ lowCutHz: 90 }]);
  });

  it("adds echoes and filters", async () => {
    const { mix, store } = setup();
    await mix({ trackId: DRUMS, delay: { timeBeats: 0.75 }, filter: { lowCutHz: 200 } });
    expect(store().committed.tracks.find(({ id }) => id === DRUMS)!.inserts).toMatchObject([
      { type: "delay", timeBeats: 0.75, feedback: 0.35 },
      { type: "filter", lowCutHz: 200, highCutHz: 20_000 },
    ]);
  });

  it("shows the mix in the project overview", async () => {
    const { deps, mix } = setup({ automation: [curve("track.volume", 1)] });
    await mix({ trackId: DRUMS, pan: 0.5, compressor: { ratio: 4 } });
    const overview = (await executeChatTool("getProjectOverview", {}, deps)) as {
      tracks: Array<{ id: string }>;
    };
    expect(overview.tracks.find(({ id }) => id === DRUMS)).toMatchObject({
      solo: false,
      mix: {
        volumeDb: 0,
        pan: 0.5,
        effects: [{ type: "compressor", ratio: 4 }],
        automation: [{ setting: "volume", enabled: true, points: [{ bar: 0, value: 0 }] }],
      },
    });
  });
});

describe("mixTracks input", () => {
  const { inputSchema } = AGENT_TOOL_DEFINITIONS.mixTracks;
  it.each([
    [{ pan: 0.2 }, true],
    [{ reverb: { enabled: false } }, true],
    [{}, false],
    [{ volumeDb: -3, changeVolumeDb: -3 }, false],
    [{ eq: { lowDb: 40 } }, false],
    [{ eq: { bypass: false } }, false],
    [{ removeEffects: ["tone"] }, true],
    [{ eq: { addAnother: true, position: 1 } }, true],
    [{ eq: { addAnother: true, id: "tone" } }, false],
  ])("%j is valid: %s", (change, valid) => {
    expect(inputSchema.safeParse({ tracks: [{ trackId: DRUMS, ...change }] }).success).toBe(valid);
  });
});
