import { AGENT_TOOL_DEFINITIONS } from "@composer/assistant/agent-tools";
import { DEMO_PROJECT, type Track } from "@composer/song";
import { TEST_RECIPES } from "@composer/song/recipe-fixtures";
import { createRecipeInsert } from "@composer/song/recipe-knobs";
import { createInitialStore, projectReducer } from "@composer/song/store";
import { createTrackInsert } from "@composer/song/track-inserts";
import { expect, it } from "vitest";

import type { ChatToolDeps } from "@/lib/agent/chat-tool-deps";
import { executeChatTool } from "@/lib/agent/chat-tools";

const DRUMS = "trk-drums";
const TAPE = { trackId: DRUMS, effectId: "tape" };
const { level: _, ...tape } = TEST_RECIPES.tape;

function setup(drums: Partial<Pick<Track, "locked" | "automation" | "inserts">> = {}) {
  let store = createInitialStore({
    ...DEMO_PROJECT,
    tracks: DEMO_PROJECT.tracks.map((track) => (track.id === DRUMS ? { ...track, ...drums } : track)),
  });
  const deps: ChatToolDeps = {
    getStore: () => store,
    dispatch: (action) => {
      store = projectReducer(store, action);
    },
    getProjectGeneration: () => 0,
  };
  return {
    run: (name: "buildEffect" | "getBuiltEffect" | "changeBuiltEffect" | "automateTracks", input: unknown) =>
      executeChatTool(name, AGENT_TOOL_DEFINITIONS[name].inputSchema.parse(input), deps),
    drums: () => store.committed.tracks.find(({ id }) => id === DRUMS)!,
    store: () => store,
  };
}

const withTape = (values = {}) => ({ inserts: [{ ...createRecipeInsert(TEST_RECIPES.tape, "tape"), values }] });

const curveOn = (knob: string) => ({
  target: `recipe:${knob}:tape` as const,
  enabled: true,
  interpolation: "linear" as const,
  points: [{ id: "ap-0", beat: 0, value: 0.5 }],
});

it("builds an effect at a place in the chain, in one undo step", async () => {
  const { run, drums, store } = setup({ inserts: [createTrackInsert("eq", "eq")] });
  const result = await run("buildEffect", { trackId: DRUMS, position: 1, effect: tape });
  expect(drums().inserts.map(({ type }) => type)).toEqual(["recipe", "eq"]);
  expect(result).toMatchObject({ ok: true, effectId: drums().inserts[0]!.id, tracks: [{ id: DRUMS }] });
  const undone = projectReducer(store(), { type: "UNDO" }).committed.tracks.find(({ id }) => id === DRUMS);
  expect(undone!.inserts).toHaveLength(1);
});

it("adds nothing if the effect makes no sense or no sound, and says where it is wrong", async () => {
  const { run, drums } = setup({ inserts: [] });
  const build = (changes: object) => run("buildEffect", { trackId: DRUMS, effect: { ...tape, ...changes } });
  expect(await build({ blocks: [{ id: "dark", block: "lowpass", in: "in" }], output: "dark" })).toMatchObject({
    ok: false,
    error: expect.stringMatching(/block “dark” \(lowpass\) hz/),
  });
  expect(await build({ blocks: [{ id: "out", block: "multiply", a: "in", b: 0 }], output: "out" })).toMatchObject({
    ok: false,
    error: expect.stringMatching(/Nothing comes out/),
  });
  expect(drums().inserts).toEqual([]);
});

it("understands a write without a line, and choices in any order", async () => {
  const { run, drums } = setup({ inserts: [] });
  const effect = {
    ...tape,
    knobs: tape.knobs.map((knob) => ("choices" in knob ? { ...knob, choices: [1, 0.25, 0.75, 0.5] } : knob)),
    blocks: tape.blocks.map((block) => (block.block === "write" ? { ...block, line: undefined } : block)),
  };
  expect(await run("buildEffect", { trackId: DRUMS, effect })).toMatchObject({ ok: true });
  expect(drums().inserts[0]).toMatchObject({ recipe: { knobs: tape.knobs, blocks: tape.blocks } });
});

it("goes on the whole mix, but not on a locked track", async () => {
  const { run, store } = setup({ locked: true });
  expect(await run("buildEffect", { trackId: DRUMS, effect: tape })).toMatchObject({ ok: false, error: expect.stringMatching(/locked/) });
  expect(await run("buildEffect", { trackId: "master", effect: tape })).toMatchObject({ ok: true });
  expect(store().committed.masterInserts.at(-1)).toMatchObject({ type: "recipe" });
});

it("reads an effect with its knobs where the user put them", async () => {
  const { run } = setup(withTape({ wobble: 0.9 }));
  const { effect } = (await run("getBuiltEffect", TAPE)) as { effect: typeof TEST_RECIPES.tape };
  expect(effect.knobs.find(({ id }) => id === "wobble")!.value).toBe(0.9);
  expect(effect.blocks).toEqual(TEST_RECIPES.tape.blocks);
});

it("turns knobs, and keeps those of a rebuilt effect that stay", async () => {
  const { run, drums } = setup(withTape({ wobble: 0.9, dust: 0.1 }));
  await run("changeBuiltEffect", { ...TAPE, knobs: [{ id: "mix", value: 0.7 }] });
  expect(drums().inserts[0]).toMatchObject({ values: { wobble: 0.9, dust: 0.1, mix: 0.7 } });
  const effect = { ...tape, name: "Dustier Tape" };
  expect(await run("changeBuiltEffect", { ...TAPE, effect, knobs: [{ id: "dust", value: 1 }] })).toMatchObject({ ok: true });
  expect(drums().inserts[0]).toMatchObject({ id: "tape", recipe: { name: "Dustier Tape" }, values: { wobble: 0.9, dust: 1, mix: 0.7 } });
  expect(drums().inserts[0]).toMatchObject({ version: 2, otherVersions: [{ version: 1, recipe: { name: "Dusty Tape" } }] });
  expect(await run("changeBuiltEffect", { ...TAPE, knobs: [{ id: "glue", value: 1 }] })).toMatchObject({
    ok: false,
    error: expect.stringMatching(/no knob with the id “glue”.*wobble/),
  });
});

it("leaves a knob to its curve, and takes away the curve of a knob that is gone", async () => {
  const { run, drums } = setup({ ...withTape(), automation: [curveOn("wobble"), curveOn("mix")] });
  expect(await run("changeBuiltEffect", { ...TAPE, knobs: [{ id: "mix", value: 1 }] })).toMatchObject({ ok: false });
  const { dirt } = TEST_RECIPES;
  const effect = {
    ...dirt,
    knobs: [...dirt.knobs, tape.knobs.find(({ id }) => id === "mix")!],
    blocks: [...dirt.blocks, { id: "mixed", block: "mix" as const, a: "in", b: dirt.output, amount: { knob: "mix" } }],
    output: "mixed",
  };
  expect(await run("changeBuiltEffect", { ...TAPE, effect })).toMatchObject({ ok: true, note: expect.stringMatching(/1 automation curve/) });
  expect(drums().automation.map(({ target }) => target)).toEqual(["recipe:mix:tape"]);
});

it("switches an effect off and on, and moves it", async () => {
  const { run, drums } = setup({ inserts: [...withTape().inserts, createTrackInsert("eq", "eq")] });
  await run("changeBuiltEffect", { ...TAPE, enabled: false });
  await run("changeBuiltEffect", { ...TAPE, position: 2 });
  expect(drums().inserts).toMatchObject([{ id: "eq" }, { id: "tape", bypass: true }]);
  await run("changeBuiltEffect", { ...TAPE, knobs: [{ id: "mix", value: 0.7 }] });
  expect(drums().inserts[1]).toMatchObject({ bypass: false });
  expect(() => run("changeBuiltEffect", TAPE)).toThrow(/Give knobs/);
});

it("tells the chat values that the knob can have", async () => {
  const short = { id: "gap", name: "Gap", min: 0.0008, max: 0.0009, value: 0.0008, unit: "s" as const };
  const recipe = { ...TEST_RECIPES.tide, knobs: [...TEST_RECIPES.tide.knobs, short] };
  const { run } = setup({ inserts: [createRecipeInsert(recipe, "tape")] });
  const points = [{ bar: 0, value: 0.0008 }, { bar: 2, value: 0.0009 }];
  const curve = { trackId: DRUMS, setting: "knob", effectId: "tape", knobId: "gap", points };
  expect(await run("automateTracks", { curves: [curve] })).toMatchObject({ tracks: [{ automation: [{ points }] }] });
});

it("moves a knob over time, in the unit of the knob", async () => {
  const { run, drums } = setup({ inserts: [createRecipeInsert(TEST_RECIPES.tide, "tape")] });
  const curve = { trackId: DRUMS, setting: "knob", effectId: "tape", knobId: "deep" };
  const points = [{ bar: 0, value: 500 }, { bar: 2, value: 16_000 }];
  expect(await run("automateTracks", { curves: [{ ...curve, points }] })).toMatchObject({
    ok: true,
    tracks: [{ automation: [{ setting: "knob", effectId: "tape", knobId: "deep", points }] }],
  });
  expect(drums().automation[0]!.points.map(({ value }) => value)).toEqual([0, 1]);
  const problem = async (changes: object) => ((await run("automateTracks", { curves: [{ ...curve, points, ...changes }] })) as { error: string }).error;
  expect(await problem({ knobId: "speed" })).toMatch(/no knob “speed” that a curve can move/);
  expect(await problem({ points: [{ bar: 0, value: 20 }] })).toMatch(/Underwater goes from 500 to 16000/);
});
