import { createTrackInsert } from "@composer/song/track-inserts";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { PlaybackSnapshot } from "./audio-engine-types";
import type { NativeEngine, NativeEngineListeners } from "./native-engine";
import { createPluginInsert } from "@composer/song/track-inserts";
import { audioSong, pluginSong } from "./native-test-song";
import { plugins } from "./plugins";

const SERUM = { name: "Serum", path: "/Serum.vst3", kind: "instrument" } as const;
import { SwitchingEngine } from "./switching-engine";

function fakeEngine(beat: number) {
  const listeners = new Set<(snapshot: PlaybackSnapshot) => void>();
  let isActive = false;
  return {
    play: vi.fn(async () => void (isActive = true)),
    stop: vi.fn(() => void (isActive = false)),
    seek: vi.fn(),
    loadProject: vi.fn(),
    applyMix: vi.fn(),
    previewInserts: vi.fn(),
    previewSend: vi.fn(),
    prepare: vi.fn(),
    setStandby: vi.fn(),
    setOutput: vi.fn(),
    noteOn: vi.fn(),
    noteOff: vi.fn(),
    auditionMidiNoteOn: vi.fn(),
    auditionMidiNoteOff: vi.fn(),
    openPlugin: vi.fn(),
    hearsInput: false,
    hearInput: vi.fn(),
    stopHearingInput: vi.fn(),
    exportSong: vi.fn(),
    exportStems: vi.fn(),
    renderMixes: vi.fn(),
    isActive: () => isActive,
    getCurrentBeat: () => beat,
    subscribe: (listener: (snapshot: PlaybackSnapshot) => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    emit: () => listeners.forEach((listener) => listener({ state: "playing", currentBeat: beat })),
  };
}

const song = audioSong();

describe("SwitchingEngine", () => {
  let browser: ReturnType<typeof fakeEngine>;
  let native: ReturnType<typeof fakeEngine>;
  let engine: SwitchingEngine;
  let listeners: NativeEngineListeners;
  const nativeExports = { exportSong: vi.fn(), exportStems: vi.fn(), renderMixes: vi.fn() };

  const listPlugins = vi.fn(async () => [SERUM]);

  beforeEach(() => {
    plugins.setAvailable([SERUM]);
    plugins.setNotice(null);
    browser = fakeEngine(1);
    native = fakeEngine(2);
    engine = new SwitchingEngine(browser as never, (on) => {
      listeners = on;
      return native as unknown as NativeEngine;
    }, nativeExports, listPlugins);
    engine.setNativeEnabled(true);
  });

  it("uses the browser's engine unless the native one is on", async () => {
    engine.setNativeEnabled(false);
    await engine.play(song, 3);
    expect(browser.play).toHaveBeenCalledExactlyOnceWith(song, 3, undefined);
    expect(native.play).not.toHaveBeenCalled();
    engine.setNativeEnabled(true);
    await engine.play(song, 4, 8);
    expect(native.play).toHaveBeenCalledExactlyOnceWith(song, 4, 8);
  });

  it("follows only the engine that plays", async () => {
    const listener = vi.fn();
    engine.subscribe(listener);
    await engine.play(song);
    browser.emit();
    expect(listener).not.toHaveBeenCalled();
    native.emit();
    expect(listener).toHaveBeenCalledExactlyOnceWith({ state: "playing", currentBeat: 2 });
    expect(engine.getCurrentBeat()).toBe(2);
  });

  it("sends both engines to the chosen output, since samples always play in the browser", () => {
    const output = { deviceId: "usb", label: "USB headphones" };
    engine.setOutput(output);
    expect(browser.setOutput).toHaveBeenCalledExactlyOnceWith(output);
    expect(native.setOutput).toHaveBeenCalledExactlyOnceWith(output);
  });

  it("plays a microphone back only through the native engine, and says when that ends", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    native.hearInput.mockImplementation(() => void (native.hearsInput = true));
    native.stopHearingInput.mockImplementation(() => void (native.hearsInput = false));
    const onInputLost = vi.fn();
    engine.onInputLost(onInputLost);
    engine.loadProject(song);
    expect(engine.hearInput("Mic")).toBe(true);
    expect(native.hearInput).toHaveBeenCalledExactlyOnceWith(song, "Mic");
    native.hearsInput = false;
    listeners.onInputLost("missing");
    expect(onInputLost).toHaveBeenLastCalledWith("missing");
    expect(onInputLost).toHaveBeenCalledOnce();

    engine.hearInput("Mic");
    listeners.onFailure(null);
    expect(native.hearsInput).toBe(false);
    expect(onInputLost).toHaveBeenLastCalledWith("failed");

    engine.setNativeEnabled(true);
    engine.hearInput("Mic");
    engine.setNativeEnabled(false);
    expect(onInputLost).toHaveBeenLastCalledWith("off");
    expect(engine.hearInput("Mic")).toBe(false);
  });

  it("gives both engines each version of the song", async () => {
    await engine.play(song);
    const louder = audioSong({ volume: 1 });
    engine.applyMix(louder);
    expect(browser.applyMix).toHaveBeenCalledWith(louder);
    expect(native.loadProject).toHaveBeenCalledWith(louder);
  });

  it("has the browser's engine hold no audio while the native one is on", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(browser.setStandby).toHaveBeenLastCalledWith(true);
    engine.setNativeEnabled(false);
    expect(browser.setStandby).toHaveBeenLastCalledWith(false);

    engine.setNativeEnabled(true);
    await engine.play(song);
    browser.play.mockImplementationOnce(async () => {
      expect(browser.setStandby).toHaveBeenLastCalledWith(false);
    });
    listeners.onFailure(5);
    expect(browser.play).toHaveBeenCalledOnce();
    // It lets go of its audio once it stops.
    expect(browser.setStandby).toHaveBeenLastCalledWith(true);
  });

  it("stops when another song is opened", async () => {
    await engine.play(song);
    engine.loadProject({ ...song, id: "another" });
    expect(native.stop).toHaveBeenCalled();
    expect(browser.play).not.toHaveBeenCalled();
  });

  it("plays on in the browser when the native engine fails, and natively from the next Play", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const withPlugin = pluginSong();
    await engine.play(withPlugin);
    native.prepare.mockClear();
    listeners.onFailure(5);
    expect(browser.play).toHaveBeenCalledExactlyOnceWith(withPlugin, 5);
    expect(engine.getCurrentBeat()).toBe(1);
    expect(plugins.getSnapshot().notice).toBe(
      "The audio engine stopped working. Until you press Play again: Saw Lead plays “Lead” instead of Serum.",
    );
    expect(native.prepare).toHaveBeenCalledWith(withPlugin);
    await vi.waitFor(() => expect(plugins.getSnapshot().available).toEqual([SERUM]));
    await engine.play(withPlugin);
    expect(native.play).toHaveBeenCalledTimes(2);
  });

  it("stays with the browser once the native engine keeps failing, until it is turned on again", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    listeners.onFailure(null);
    await engine.play(pluginSong());
    listeners.onFailure(5);
    expect(plugins.getSnapshot().notice).toBe(
      "The audio engine keeps failing. Until you restart Composer: Saw Lead plays “Lead” instead of Serum.",
    );
    await engine.play(song);
    expect(native.play).toHaveBeenCalledOnce();
    engine.setNativeEnabled(true);
    await engine.play(song);
    expect(native.play).toHaveBeenCalledTimes(2);
  });

  it("corrects what it said when the native engine fails again before the next Play", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    await engine.play(pluginSong());
    listeners.onFailure(5);
    listeners.onFailure(null);
    expect(browser.play).toHaveBeenCalledOnce();
    expect(plugins.getSnapshot().notice).toMatch(/^The audio engine keeps failing\./);
  });

  it("leaves the native engine off if it fails after it was turned off", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    await engine.play(pluginSong());
    engine.setNativeEnabled(false);
    listeners.onFailure(5);
    expect(browser.play).toHaveBeenCalledOnce();
    expect(plugins.getSnapshot().notice).toMatch(/^The new audio engine is off\./);
    expect(engine.isNativeEnabled).toBe(false);
  });

  it("starts the native engine again when failures are far apart", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const now = vi.spyOn(performance, "now").mockReturnValue(0);
    listeners.onFailure(null);
    now.mockReturnValue(61_000);
    listeners.onFailure(null);
    now.mockRestore();
    await engine.play(song);
    expect(native.play).toHaveBeenCalledOnce();
  });

  it("plays plugins natively, and says so when something else has to stand in", async () => {
    await engine.play(pluginSong());
    expect(native.play).toHaveBeenCalledOnce();
    expect(plugins.getSnapshot().notice).toBeNull();
    engine.setNativeEnabled(false);
    await engine.play(pluginSong());
    expect(plugins.getSnapshot().notice).toBe(
      "The new audio engine is off. Saw Lead plays “Lead” instead of Serum.",
    );
    engine.setNativeEnabled(true);
    await engine.play(pluginSong({ name: "Massive" }));
    expect(native.play).toHaveBeenCalledTimes(2);
    expect(plugins.getSnapshot().notice).toBe(
      "Some plugins aren’t available. Saw Lead plays “Lead” instead of Massive.",
    );
  });

  it("says which effects a song goes without, but not the ones that are off", async () => {
    const song = pluginSong();
    song.masterInserts = [
      createPluginInsert("Kickstart"),
      { ...createPluginInsert("ShaperBox"), bypass: true },
    ];
    await engine.play(song);
    expect(plugins.getSnapshot().notice).toBe(
      "Some plugins aren’t available. “Master” plays without Kickstart.",
    );
    plugins.setAvailable([SERUM, { name: "Kickstart", path: "/Kickstart.vst3", kind: "effect" }]);
    plugins.setNotice(null);
    await engine.play({ ...song });
    expect(plugins.getSnapshot().notice).toBeNull();
  });

  it("passes on what someone sets in a plugin's window", () => {
    const listener = vi.fn();
    engine.onPluginChange(listener);
    listeners.onPluginReport({ channelId: "lead" }, "Serum", { id: 1, state: "bmV3" });
    expect(listener).toHaveBeenCalledExactlyOnceWith({ channelId: "lead" }, { name: "Serum", state: "bmV3" });
    const turned = [{ id: 5, value: 0.5 }];
    listeners.onPluginReport({ channelId: "lead" }, "Serum", { id: 1, state: "bmV3", turned });
    expect(listener).toHaveBeenLastCalledWith({ channelId: "lead" }, { name: "Serum", state: "bmV3", values: turned });
  });

  it("plays on without a plugin that can't be loaded, and says why", async () => {
    const withPlugin = pluginSong();
    await engine.play(withPlugin);
    listeners.onPluginReport({ channelId: "lead" }, "Serum", { id: 1, problem: "it is broken", isLoaded: false });
    expect(native.loadProject).toHaveBeenCalledExactlyOnceWith(withPlugin);
    expect(browser.play).not.toHaveBeenCalled();
    expect(plugins.getSnapshot()).toMatchObject({
      available: [],
      notice: "Serum couldn’t be loaded: it is broken.",
    });
  });

  it("keeps the instruments up to date while nothing plays, and opens plugins' windows", () => {
    const withPlugin = pluginSong();
    engine.loadProject(withPlugin);
    expect(native.prepare).toHaveBeenCalledExactlyOnceWith(withPlugin);
    engine.setNativeEnabled(false);
    engine.loadProject(withPlugin);
    expect(native.prepare).toHaveBeenCalledOnce();
    engine.setNativeEnabled(true);
    expect(native.prepare).toHaveBeenCalledTimes(2);
    engine.openPlugin({ channelId: "lead" });
    expect(native.openPlugin).toHaveBeenCalledWith(withPlugin, { channelId: "lead" });
  });

  it("plays notes by hand through the engine that is on, and lets go of them in both", () => {
    engine.auditionMidiNoteOn("lead", 60);
    expect(native.noteOn).toHaveBeenCalledExactlyOnceWith("lead", 60, 100);
    expect(browser.auditionMidiNoteOn).not.toHaveBeenCalled();
    engine.setNativeEnabled(false);
    engine.auditionMidiNoteOff("lead", 60);
    expect(native.noteOff).toHaveBeenCalledExactlyOnceWith("lead", 60);
    expect(browser.auditionMidiNoteOff).toHaveBeenCalledExactlyOnceWith("lead", 60);
    engine.auditionMidiNoteOn("lead", 60, 80);
    expect(browser.auditionMidiNoteOn).toHaveBeenCalledExactlyOnceWith("lead", 60, 80);
    engine.stop();
    expect(native.stop).toHaveBeenCalledOnce();
    expect(browser.stop).toHaveBeenCalledOnce();
  });

  it("exports through the engine that is on", () => {
    vi.clearAllMocks();
    void engine.exportSong(song);
    void engine.exportStems(song);
    expect(nativeExports.exportSong).toHaveBeenCalledExactlyOnceWith(song, undefined);
    expect(nativeExports.exportStems).toHaveBeenCalledExactlyOnceWith(song, undefined);
    expect(browser.exportSong).not.toHaveBeenCalled();
    engine.setNativeEnabled(false);
    void engine.exportSong(song);
    expect(browser.exportSong).toHaveBeenCalledExactlyOnceWith(song, undefined);
  });

  it("lets a device be heard while its knob is turned, wherever the song plays", async () => {
    const chorus = createTrackInsert("chorus");
    const withChorus = audioSong({ inserts: [chorus] });
    const turned = [{ ...chorus, depth: 0.9 }];
    engine.loadProject(withChorus);
    engine.previewInserts("track", turned);
    expect(native.loadProject).not.toHaveBeenCalled();

    await engine.play(withChorus);
    engine.previewInserts("track", turned);
    expect(browser.previewInserts).toHaveBeenCalledTimes(2);
    expect(native.loadProject).toHaveBeenCalledExactlyOnceWith(audioSong({ inserts: turned }));
  });

  it("lets a device change a note that is held while nothing plays", () => {
    const inserts = [createTrackInsert("chorus")];
    engine.loadProject(song);
    engine.previewInserts("track", inserts);
    expect(native.prepare).toHaveBeenLastCalledWith(audioSong({ inserts }));
  });

  it("lets a send be heard while it is dragged", async () => {
    await engine.play(song);
    engine.previewSend("track", "reverb", 0.5);
    expect(browser.previewSend).toHaveBeenCalledExactlyOnceWith("track", "reverb", 0.5);
    expect(native.loadProject).toHaveBeenLastCalledWith(audioSong({ sends: { reverb: 0.5 } }));
  });
});
