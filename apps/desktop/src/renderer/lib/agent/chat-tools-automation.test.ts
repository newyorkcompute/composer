import { describe, expect, it } from "vitest";

import { executeChatTool } from "@/lib/agent/chat-tools";
import type { ChatToolDeps } from "@/lib/agent/chat-tool-deps";
import { AGENT_TOOL_DEFINITIONS } from "@composer/assistant/agent-tools";
import { DEMO_PROJECT, type Track } from "@composer/song";
import { createInitialStore, projectReducer } from "@composer/song/store";
import { createTrackInsert } from "@composer/song/track-inserts";

const DRUMS = "trk-drums";
const CHORDS = "trk-chords";
const SWEEP = "insert:filter:highCutHz:sweep";

function setup(drums: Partial<Pick<Track, "locked" | "automation" | "inserts">> = {}) {
  let store = createInitialStore({
    ...DEMO_PROJECT,
    tracks: DEMO_PROJECT.tracks.map((track) =>
      track.id === DRUMS
        ? { ...track, inserts: [createTrackInsert("filter", "sweep")], ...drums }
        : track,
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
    automate: (...curves: unknown[]) => executeChatTool("automateTracks", { curves }, deps),
    lanes: () =>
      store.committed.tracks
        .find(({ id }) => id === DRUMS)!
        .automation.map(({ target, enabled, points }) => ({
          target,
          enabled,
          points: points.map(({ beat, value }) => [beat, value]),
        })),
    store: () => store,
  };
}

const lane = (enabled: boolean, ...points: [beat: number, value: number][]) => ({
  target: SWEEP,
  enabled,
  interpolation: "linear" as const,
  points: points.map(([beat, value]) => ({ id: `ap-${beat}`, beat, value })),
}) as const;

describe("automateTracks", () => {
  it("draws a filter sweep and a fade in one undo step, and reports them", async () => {
    const { automate, lanes, deps, store } = setup();
    const before = store().committed.tracks;
    const sweep = [{ bar: 0, value: 300 }, { bar: 4, value: 18_000 }];
    const fade = [{ bar: 1.5, value: 0 }, { bar: 2, value: -20 }];
    const result = await automate(
      { trackId: DRUMS, setting: "filter.highCutHz", points: sweep },
      { trackId: DRUMS, setting: "volume", points: fade },
    );

    expect(lanes()).toEqual([
      { target: SWEEP, enabled: true, points: [[0, 300], [16, 18_000]] },
      { target: "track.volume", enabled: true, points: [[6, 1], [8, expect.closeTo(0.1)]] },
    ]);
    expect(result).toMatchObject({
      ok: true,
      tracks: [
        {
          id: DRUMS,
          automation: [
            { setting: "filter.highCutHz", effectId: "sweep", points: sweep },
            { setting: "volume", points: fade },
          ],
        },
      ],
    });
    deps.dispatch({ type: "UNDO" });
    expect(store().committed.tracks).toEqual(before);
  });

  it("fades out the whole mix", async () => {
    const { automate, store } = setup();
    const points = [{ bar: 2, value: 0 }, { bar: 4, value: -100 }];
    const result = await automate({ trackId: "master", setting: "volume", points });
    expect(store().committed.masterAutomation).toMatchObject([
      { target: "master.volume", points: [{ beat: 8, value: 1 }, { beat: 16, value: expect.closeTo(0) }] },
    ]);
    expect(result).toMatchObject({
      tracks: [{ id: "master", automation: [{ setting: "volume", points }] }],
    });
  });

  it("replaces only the stretch it draws", async () => {
    const { automate, lanes } = setup({
      automation: [lane(true, [0, 500], [8, 600], [12, 700], [20, 800])],
    });
    await automate({
      trackId: DRUMS,
      setting: "filter.highCutHz",
      points: [{ bar: 3, value: 2000 }, { bar: 2, value: 1000 }],
    });
    expect(lanes()[0]!.points).toEqual([[0, 500], [8, 1000], [12, 2000], [20, 800]]);
  });

  it("doesn't bring back the points of a curve that was off", async () => {
    const { automate, lanes } = setup({ automation: [lane(false, [0, 500], [20, 800])] });
    const points = [{ bar: 2, value: 1000 }];
    await automate({ trackId: DRUMS, setting: "filter.highCutHz", points });
    expect(lanes()).toEqual([{ target: SWEEP, enabled: true, points: [[8, 1000]] }]);
  });

  it("removes a curve", async () => {
    const { automate, lanes } = setup({ automation: [lane(true, [0, 500])] });
    await automate({ trackId: DRUMS, setting: "filter.highCutHz", remove: true });
    expect(lanes()).toEqual([]);
  });

  const point = (value: number, bar = 0) => ({ points: [{ bar, value }] });
  it.each([
    ["a shared effect", {}, { trackId: "fx-room", setting: "volume", ...point(0) }, /Shared effects/],
    ["the pan of the whole mix", {}, { trackId: "master", setting: "pan", ...point(0) }, /no pan/],
    ["the whole mix above its top", {}, { trackId: "master", setting: "volume", ...point(3) }, /from -100 to 0/],
    ["a locked track", { locked: true }, { setting: "volume", ...point(0) }, /locked/],
    ["an effect that isn't there", {}, { setting: "delay.wet", ...point(0.3) }, /no such delay/],
    [
      "an effect that is off",
      { inserts: [{ ...createTrackInsert("filter", "sweep"), bypass: true }] },
      { setting: "filter.highCutHz", ...point(900) },
      /is off/,
    ],
    ["a value out of range", {}, { setting: "volume", ...point(12) }, /from -100 to 6/],
    ["a bar after the end", {}, { setting: "pan", ...point(0, 5000) }, /bars long/],
    ["a curve that isn't there", {}, { setting: "pan", remove: true }, /no pan automation/],
  ])("changes nothing at all for %s", async (_name, drums, curve, error) => {
    const { automate, store } = setup(drums);
    const before = store();
    const result = await automate(
      { trackId: CHORDS, setting: "pan", ...point(0.5) },
      { trackId: DRUMS, ...curve },
    );
    expect(result).toMatchObject({ ok: false, error: expect.stringMatching(error) });
    expect(store()).toBe(before);
  });
});

describe("automateTracks input", () => {
  const { inputSchema } = AGENT_TOOL_DEFINITIONS.automateTracks;
  const points = [{ bar: 0, value: 0 }];
  it.each([
    [{ setting: "eq.lowDb", points }, true],
    [{ setting: "pan", remove: true }, true],
    [{ setting: "pan" }, false],
    [{ setting: "pan", points, remove: true }, false],
    // The reverb would have to stop its sound to change this one.
    [{ setting: "reverb.decaySeconds", points }, false],
  ])("%j is valid: %s", (curve, valid) => {
    expect(inputSchema.safeParse({ curves: [{ trackId: DRUMS, ...curve }] }).success).toBe(valid);
  });
});
