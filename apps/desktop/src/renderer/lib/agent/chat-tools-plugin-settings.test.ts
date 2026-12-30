import type { OfflineReply } from "@composer/engine";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** Commands stay readable here: each message is the call that made it. */
type Sent = { type: string; [key: string]: unknown };

vi.mock("@composer/engine", () => ({
  EngineCommands: class {
    configure = () => ({ type: "configure" });
    addAudio = () => [];
    addPlugin = (_: number, { path }: { path: string }, state?: Uint8Array) => ({ type: "addPlugin", path, state });
    listSettings = () => ({ type: "listSettings" });
    readSettings = (_: number, ids: number[], range: object) => ({ type: "readSettings", ids, from: 0, to: 1, ...range });
    changeSetting = (_: number, settingId: number, value: number) => ({ type: "changeSetting", settingId, value });
    savePlugin = () => ({ type: "savePlugin" });
    setScore = (score: object) => ({ type: "setScore", score });
    startOffline = () => ({ type: "startOffline" });
    render = (seconds: number) => ({ type: "render", seconds });
  },
}));

import { executeChatTool } from "@/lib/agent/chat-tools";
import { kickstartTrigger } from "@/lib/audio/kickstart-trigger";
import { kickstartState } from "@/lib/audio/kickstart-trigger.test-helpers";
import { pluginSong } from "@/lib/audio/native-test-song";
import { plugins } from "@/lib/audio/plugins";
import type { MidiTrack, ProjectStore } from "@composer/song";
import { drawAutomationPoints } from "@composer/song/track-automation";
import { createPluginInsert, withSidechain } from "@composer/song/track-inserts";
import { createInitialStore, projectReducer } from "@composer/song/store";

const PITCH = 0;
const LEVEL = 1;

/** A synth whose color can't be heard. */
class FakeSynth {
  sent: Sent[] = [];
  values = [0.5, 1, 0];
  problem: string | null = null;
  isStuck = false;
  /** If it keeps something that isn't among its settings. */
  ownState: string | null = null;
  /** Of its sound, once its color is blue. */
  blueLatencySeconds = 0;
  onRender = () => {};

  text(id: number, value: number): string {
    if (id === PITCH) return String(Math.round(100 + 1900 * value));
    if (id === LEVEL) return `${(40 * value - 40).toFixed(1)} dB`;
    // The color.
    return value < 0.5 ? "Red" : "Blue";
  }

  /** What it saved itself. Other states leave it as it is. */
  load(state: Uint8Array | undefined): void {
    const values = new TextDecoder().decode(state).split(",").map(Number);
    if (values.length === 3) this.values = values;
  }

  answer(message: Sent): OfflineReply {
    this.sent.push(message);
    const reply = (report: object) => ({ plugins: [{ id: 1, ...report }], samples: new Float32Array() }) as OfflineReply;
    switch (message.type) {
      case "addPlugin":
        if (this.problem) return reply({ problem: this.problem, isLoaded: false });
        this.load(message.state as Uint8Array | undefined);
        if (this.ownState && message.state) this.ownState = btoa(String.fromCharCode(...(message.state as Uint8Array)));
        break;
      case "listSettings":
        return reply({
          settings: ["Pitch", "Level", "Color"].map((name, id) => ({
            id, name, units: id === PITCH ? "Hz" : "", value: this.values[id]!, text: this.text(id, this.values[id]!),
          })),
        });
      case "readSettings": {
        const { ids, from, to, steps } = message as unknown as { ids: number[]; from: number; to: number; steps: number };
        const at = (step: number) => from + ((to - from) * step) / steps;
        return reply({ texts: ids.map((id) => Array.from({ length: steps + 1 }, (_, step) => this.text(id, at(step)))) });
      }
      case "changeSetting":
        this.values[message.settingId as number] = message.value as number;
        if (this.values[2]! >= 0.5) return reply({ latencySeconds: this.blueLatencySeconds });
        break;
      case "savePlugin":
        return reply({ state: this.ownState ?? btoa(this.values.map((value) => value.toFixed(3)).join()) });
      case "render": {
        this.onRender();
        const hz = 100 + 1900 * this.values[PITCH]!;
        const level = 10 ** ((40 * this.values[LEVEL]! - 40) / 20);
        const late = this.values[2]! >= 0.5 ? this.blueLatencySeconds : 0;
        const samples = Float32Array.from({ length: 2 * 48_000 * (message.seconds as number) }, (_, index) =>
          level * Math.sin(2 * Math.PI * hz * (Math.floor(index / 2) / 48_000 - late)));
        return { plugins: [], samples };
      }
    }
    return { plugins: [], samples: new Float32Array() };
  }
}

describe("a plugin's settings in the chat", () => {
  let synth: FakeSynth;
  let store: ProjectStore;
  let projectGeneration: number;
  const stopOffline = vi.fn();
  const readSerumPreset = vi.fn();
  const listSerumPresets = vi.fn(async () => ["Bass/BA Deep", "Pads/PD Warm", "Pads/PD Cold"]);
  const plugin = () => (store.committed.tracks[1] as MidiTrack).plugin;
  const run = (tool: string, input: object, trackId = "lead") =>
    executeChatTool(tool, { trackId, ...input }, {
      getStore: () => store,
      dispatch: (action) => void (store = projectReducer(store, action)),
      getProjectGeneration: () => projectGeneration,
    });
  const set = (...changes: [setting: string, value: string][]) =>
    run("setPluginSettings", { changes: changes.map(([setting, value]) => ({ setting, value })) });

  beforeEach(() => {
    synth = new FakeSynth();
    projectGeneration = 0;
    store = createInitialStore(pluginSong({ name: "Serum", state: btoa("saved") }));
    stopOffline.mockClear();
    plugins.setAvailable([{ name: "Serum", path: "/Serum.vst3", kind: "instrument" }]);
    const nativeEngine = {
      startOffline: async () => 7,
      sendOffline: async (_: number, message: unknown) =>
        synth.isStuck ? new Promise(() => {}) : synth.answer(message as Sent),
      stopOffline,
      readSerumPreset,
      listSerumPresets,
    };
    vi.stubGlobal("window", { composer: { nativeEngine }, setTimeout, clearTimeout });
  });

  afterEach(() => vi.unstubAllGlobals());

  it("are read from a copy that sounds like the track's, which then ends", async () => {
    expect(await run("getPluginSettings", {})).toMatchObject({
      ok: true,
      plugin: "Serum",
      settings: [
        "Pitch | 1050 Hz | 100 Hz to 2000 Hz, halfway 1050 Hz",
        "Level | 0.0 dB | -40.0 dB to 0.0 dB, halfway -20.0 dB",
        "Color | Red | Red, Blue",
      ].join("\n"),
    });
    const loaded = synth.sent.find(({ type }) => type === "addPlugin")!;
    expect(loaded).toMatchObject({ path: "/Serum.vst3", state: new TextEncoder().encode("saved") });
    expect(stopOffline).toHaveBeenCalledExactlyOnceWith(7);
    expect(await run("getPluginSettings", { search: "lev" })).toMatchObject({
      settings: expect.stringMatching(/^Level[^\n]*$/),
    });
  });

  it("change the track's sound, as one step to undo, and say what was heard", async () => {
    const before = plugin();
    expect(await set(["pitch", "0.4 kHz"], ["Level", "-6 dB"])).toMatchObject({
      ok: true,
      changed: [
        { setting: "Pitch", was: "1050 Hz", now: "400 Hz" },
        { setting: "Level", was: "0.0 dB", now: "-6.0 dB" },
      ],
      sound: { hasChanged: true, loudness: { before: "-3.0 dB", after: "-9.0 dB" } },
      note: undefined,
    });
    expect(atob(plugin()!.state!)).toBe("0.158,0.850,0.000");
    store = projectReducer(store, { type: "UNDO" });
    expect(plugin()).toEqual(before);
  });

  it("say so when the change can't be heard, even if it makes the plugin sound later", async () => {
    synth.blueLatencySeconds = 0.25;
    expect(await set(["Color", "Blue"])).toMatchObject({
      ok: true,
      sound: { hasChanged: false },
      note: expect.stringMatching(/sounds the same/),
    });
    expect(await set(["Color", "Blue"])).toMatchObject({ note: expect.stringMatching(/already/) });
  });

  it("keep what is possible of a request, and explain the rest", async () => {
    expect(await set(["Color", "Green"], ["Reverb", "10 %"], ["Level", "-20 dB"])).toMatchObject({
      ok: true,
      changed: [{ setting: "Level" }],
      failed: [
        { setting: "Color", problem: expect.any(String), setTo: "Color | Red | Red, Blue" },
        { setting: "Reverb", problem: "there is no such setting" },
      ],
    });
    expect(await set(["Color", "Blue"], ["Color", "Green"])).toMatchObject({
      failed: [{ setTo: "Color | Blue | Red, Blue" }],
    });
    const before = store;
    expect(await set(["Reverb", "10 %"])).toMatchObject({ ok: false });
    expect(store).toBe(before);
  });

  it("leave a knob alone that a curve moves, and take the others along", async () => {
    const knobs = [
      { id: PITCH, name: "Pitch", value: 0.25 },
      { id: LEVEL, name: "Level", value: 1 },
    ];
    const { automation } = drawAutomationPoints([], `knob:${PITCH}:`, [{ beat: 0, value: 1 }]);
    store = createInitialStore(pluginSong({ name: "Serum", state: btoa("0.900,1.000,0.000"), knobs }, { automation }));
    expect(await run("getPluginSettings", { search: "pitch" })).toMatchObject({
      settings: expect.stringMatching(/^Pitch \| 575 Hz/),
    });
    expect(await set(["Pitch", "400 Hz"], ["Level", "-20 dB"])).toMatchObject({
      ok: true,
      changed: [{ setting: "Level" }],
      failed: [{ setting: "Pitch", problem: expect.stringMatching(/curve/) }],
    });
    expect(plugin()!.knobs).toEqual([knobs[0], { ...knobs[1], value: 0.5 }]);
  });

  it("don't undo what the user did in the plugin meanwhile", async () => {
    const turned = { name: "Serum", state: btoa("turned by hand") };
    synth.onRender = () => {
      store = projectReducer(store, { type: "SET_TRACK_PLUGIN", trackId: "lead", plugin: turned });
    };
    expect(await set(["Level", "-20 dB"])).toMatchObject({ ok: false });
    expect(plugin()).toEqual(turned);
  });

  it("don't change once a curve has begun to move a knob", async () => {
    const knob = { id: LEVEL, name: "Level", value: 1 };
    synth.onRender = () => {
      store = projectReducer(store, { type: "ADD_PLUGIN_KNOB", channelId: "lead", knob });
      const curve = { channelId: "lead", target: `knob:${LEVEL}:`, point: { beat: 0, value: 1 } } as const;
      store = projectReducer(store, { type: "UPSERT_TRACK_AUTOMATION_POINT", ...curve });
    };
    expect(await set(["Level", "-20 dB"])).toMatchObject({ ok: false, error: expect.stringMatching(/curve/) });
    expect(plugin()!.knobs).toEqual([knob]);
  });

  it("don't put a knob back that has moved in the song meanwhile", async () => {
    const pitch = (value: number) => ({ id: PITCH, name: "Pitch", value });
    const state = btoa("0.900,1.000,0.000");
    store = createInitialStore(pluginSong({ name: "Serum", state, knobs: [pitch(0.25)] }));
    synth.onRender = () => {
      store = projectReducer(store, { type: "REMOVE_PLUGIN_KNOB", channelId: "lead", knobId: PITCH });
      store = projectReducer(store, { type: "ADD_PLUGIN_KNOB", channelId: "lead", knob: pitch(0.9) });
    };
    expect(await set(["Level", "-20 dB"])).toMatchObject({ ok: false });
    expect(plugin()!.knobs).toEqual([pitch(0.9)]);
  });

  it.each<[string, () => void]>([
    ["the user is turning a knob", () => plugins.setChanging({ channelId: "lead" }, true)],
    ["another song is open", () => void (projectGeneration += 1)],
    ["the plugins were turned off", () => plugins.setAvailable([])],
  ])("aren't changed in the song when %s by then", async (_, happen) => {
    const before = store;
    synth.onRender = happen;
    expect(await set(["Level", "-20 dB"])).toMatchObject({ ok: false });
    expect(store).toBe(before);
    plugins.setAvailable([]);
  });

  it("don't wait forever for a plugin that hangs", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("window", { ...window, setTimeout, clearTimeout });
    synth.isStuck = true;
    const result = run("getPluginSettings", {});
    await vi.runAllTimersAsync();
    expect(await result).toMatchObject({ ok: false, error: expect.stringMatching(/stopped answering/) });
    expect(stopOffline).toHaveBeenCalledOnce();
    vi.useRealTimers();
  });

  describe("of an effect", () => {
    const inserts = [createPluginInsert("Kickstart", "duck"), createPluginInsert("Echo", "echo")];
    const duckOf = () => store.committed.masterInserts[0];
    const testSong = () => synth.sent.findLast(({ type }) => type === "setScore")!.score;
    beforeEach(() => {
      plugins.setAvailable([{ name: "Kickstart", path: "/Kickstart.vst3", kind: "effect" }]);
      store = createInitialStore({
        ...pluginSong(undefined, { inserts: [inserts[0]!] }),
        masterInserts: withSidechain(inserts, "duck", "track"),
      });
    });

    it("change where it is, with one undo, and a test that it can duck to", async () => {
      const before = duckOf();
      const changes = [{ setting: "Level", value: "-20 dB" }];
      expect(await run("setPluginSettings", { effectId: "duck", changes }, "master")).toMatchObject({
        ok: true,
        track: { id: "master" },
        plugin: "Kickstart",
        effectId: "duck",
        sidechainTrackId: "track",
        sound: { hasChanged: true },
      });
      expect(duckOf()).toEqual({ ...before, state: btoa("0.500,0.500,0.000") });
      expect(testSong()).toMatchObject({
        tracks: [{ devices: [{ type: "plugin", sidechain: { track: 1 } }] }, { gain: 0 }],
        notes: [],
      });
      store = projectReducer(store, { type: "UNDO" });
      expect(duckOf()).toEqual(before);
    });

    it("are found by its track alone, unless there are several or something else plays it", async () => {
      expect(await run("getPluginSettings", {}, "master")).toMatchObject({
        ok: false,
        error: expect.stringMatching(/duck \(Kickstart\), echo \(Echo\)/),
      });
      store = createInitialStore(pluginSong({ name: "Serum" }, { inserts: [inserts[0]!] }));
      expect(await run("getPluginSettings", {})).toMatchObject({ error: expect.stringMatching(/Serum/) });
      expect(await run("getPluginSettings", { effectId: "duck" })).toMatchObject({ plugin: "Kickstart" });
      const [audio, lead] = store.committed.tracks;
      store = createInitialStore({ ...store.committed, tracks: [{ ...audio!, inserts: [inserts[0]!] }, lead!] });
      expect(await run("getPluginSettings", {}, "track")).toMatchObject({ plugin: "Kickstart" });
    });

    it("have the trigger of Kickstart too, which is only in what it saves", async () => {
      synth.ownState = kickstartState(0);
      const settings = await run("getPluginSettings", { effectId: "duck", search: "trigger" }, "master");
      expect(settings).toMatchObject({ settings: expect.stringMatching(/^Trigger \| Sync to the tempo \| /) });
      const changes = [{ setting: "Trigger", value: "Sidechain audio only" }];
      expect(await run("setPluginSettings", { effectId: "duck", changes }, "master")).toMatchObject({
        ok: true,
        changed: [{ setting: "Trigger", was: "Sync to the tempo", now: "Sidechain audio only" }],
      });
      const [duck] = store.committed.masterInserts;
      expect(await kickstartTrigger((duck as { state: string }).state)).toBe(4);
    });

    it("stay as they are on a locked track, or when it was taken away by then", async () => {
      const changes = [{ setting: "Level", value: "-20 dB" }];
      store = createInitialStore(pluginSong(undefined, { inserts: [inserts[0]!], locked: true }));
      const before = store;
      const set = () => run("setPluginSettings", { effectId: "duck", changes });
      expect(await set()).toMatchObject({ ok: false, error: expect.stringMatching(/locked/) });
      expect(store).toBe(before);
      store = createInitialStore(pluginSong(undefined, { inserts: [inserts[0]!] }));
      synth.onRender = () => {
        store = projectReducer(store, { type: "SET_CHANNEL_INSERTS", channelId: "lead", inserts: [] });
      };
      expect(await set()).toMatchObject({ ok: false, error: expect.stringMatching(/took the plugin away/) });
    });
  });

  describe("from a Serum preset", () => {
    const preset = "Pads/PD Warm";
    const load = (trackId?: string) => run("loadSerumPreset", { preset }, trackId);

    beforeEach(() => {
      const macros = ["Cutoff", "Size"];
      const state = btoa("0.000,0.500,0.000");
      readSerumPreset.mockResolvedValue({ state, author: "", description: "MW -> cutoff", macros });
    });

    it("are found by name, or by folder", async () => {
      expect(await run("searchSerumPresets", { search: "warm pad" })).toMatchObject({
        ok: true, count: 2, presets: "Pads/PD Warm\nPads/PD Cold",
      });
      expect(await run("searchSerumPresets", {})).toMatchObject({ count: 3, folders: "Bass | 1\nPads | 2" });
      expect(await run("searchSerumPresets", { search: "zither" })).toMatchObject({ ok: false });
      listSerumPresets.mockResolvedValueOnce([]);
      expect(await run("searchSerumPresets", { search: "pad" })).toMatchObject({
        ok: false, error: expect.stringMatching(/found no Serum presets/),
      });
    });

    it("replace the track's sound, as one step to undo, and say how it compares", async () => {
      const before = plugin();
      expect(await load()).toMatchObject({
        ok: true,
        preset,
        author: undefined,
        description: "MW -> cutoff",
        macros: ["Cutoff", "Size"],
        sound: { loudness: { before: "-3.0 dB", after: "-23.0 dB" }, brightness: { after: "100 Hz" } },
      });
      expect(readSerumPreset).toHaveBeenLastCalledWith(preset);
      expect(plugin()).toEqual({ name: "Serum", state: btoa("0.000,0.500,0.000") });
      store = projectReducer(store, { type: "UNDO" });
      expect(plugin()).toEqual(before);
    });

    it("leave the song as it is when the file, the track or the moment is wrong", async () => {
      expect(await load("track")).toMatchObject({ ok: false });
      plugins.setAvailable([{ name: "Other", path: "/Other.vst3", kind: "instrument" }]);
      store = createInitialStore(pluginSong({ name: "Other" }));
      let before = store;
      expect(await load()).toMatchObject({ ok: false, error: expect.stringMatching(/Serum doesn't play/) });
      expect(store).toBe(before);
      plugins.setAvailable([{ name: "Serum", path: "/Serum.vst3", kind: "instrument" }]);
      before = store = createInitialStore(pluginSong({ name: "Serum" }));
      synth.onRender = () => void (projectGeneration = 1);
      expect(await load()).toMatchObject({ ok: false, error: expect.stringMatching(/another song/) });
      readSerumPreset.mockRejectedValue(new Error("There is no such preset."));
      expect(await load()).toMatchObject({ ok: false, error: expect.stringMatching(/no such preset/) });
      expect(store).toBe(before);
    });
  });

  it("are out of reach without a plugin, or when it fails", async () => {
    expect(await run("getPluginSettings", {}, "track")).toMatchObject({ ok: false });
    synth.problem = "no licence";
    expect(await set(["Level", "-20 dB"])).toEqual({
      ok: false,
      error: "Serum couldn't be reached: no licence",
    });
    expect(stopOffline).toHaveBeenCalledOnce();
    plugins.setAvailable([]);
    expect(await run("getPluginSettings", {})).toMatchObject({
      ok: false,
      error: expect.stringMatching(/turned on in Settings/),
    });
  });
});
