import { createTrackInsert } from "@composer/song/track-inserts";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { AudioEngine, PlaybackSnapshot } from "./audio-engine-types";
import type { NativeEngine, NativeEngineListeners } from "./native-engine";
import { audioSong, pluginSong } from "./native-test-song";
import { plugins } from "./plugins";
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
    loadPlugins: vi.fn(),
    openPlugin: vi.fn(),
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
/** The native engine has no automation yet. */
const withAutomation = audioSong({
  automation: [
    {
      target: "track.volume",
      enabled: true,
      interpolation: "linear",
      points: [{ id: "point", beat: 0, value: 1 }],
    },
  ],
});

describe("SwitchingEngine", () => {
  let browser: ReturnType<typeof fakeEngine>;
  let native: ReturnType<typeof fakeEngine>;
  let engine: SwitchingEngine;
  let listeners: NativeEngineListeners;

  beforeEach(() => {
    plugins.setAvailable([{ name: "Serum", path: "/Serum.vst3" }]);
    plugins.setNotice(null);
    browser = fakeEngine(1);
    native = fakeEngine(2);
    engine = new SwitchingEngine(browser as unknown as AudioEngine, (on) => {
      listeners = on;
      return native as unknown as NativeEngine;
    });
    engine.setNativeEnabled(true);
  });

  it("uses the browser's engine unless the native one is on and can play the song", async () => {
    await engine.play(withAutomation, 3);
    expect(browser.play).toHaveBeenCalledWith(withAutomation, 3, undefined);
    engine.setNativeEnabled(false);
    await engine.play(song);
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

  it("gives both engines each version of the song", async () => {
    await engine.play(song);
    const louder = audioSong({ volume: 1 });
    engine.applyMix(louder);
    expect(browser.applyMix).toHaveBeenCalledWith(louder);
    expect(native.loadProject).toHaveBeenCalledWith(louder);
  });

  it("plays on in the browser after an edit the native engine can't play", async () => {
    await engine.play(song);
    engine.loadProject(withAutomation);
    expect(native.stop).toHaveBeenCalled();
    expect(browser.play).toHaveBeenCalledExactlyOnceWith(withAutomation, 2);
    expect(engine.getCurrentBeat()).toBe(1);
  });

  it("stops when another song is opened", async () => {
    await engine.play(song);
    engine.loadProject({ ...song, id: "another" });
    expect(native.stop).toHaveBeenCalled();
    expect(browser.play).not.toHaveBeenCalled();
  });

  it("plays on in the browser when the native engine fails, and stays there", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    await engine.play(song);
    listeners.onFailure(5);
    expect(browser.play).toHaveBeenCalledExactlyOnceWith(song, 5);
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
  });

  it("passes on what someone sets in a plugin's window", () => {
    const listener = vi.fn();
    engine.onPluginChange(listener);
    listeners.onPluginReport("lead", "Serum", { id: 1, state: "bmV3" });
    expect(listener).toHaveBeenCalledExactlyOnceWith("lead", { name: "Serum", state: "bmV3" });
  });

  it("plays on in the browser without a plugin that can't be loaded", async () => {
    const withPlugin = pluginSong();
    await engine.play(withPlugin);
    listeners.onPluginReport("lead", "Serum", { id: 1, problem: "it is broken", isLoaded: false });
    expect(browser.play).toHaveBeenCalledExactlyOnceWith(withPlugin, 2);
    expect(plugins.getSnapshot().available).toEqual([]);
  });

  it("keeps the plugins up to date while nothing plays, and opens their windows", () => {
    const withPlugin = pluginSong();
    engine.loadProject(withPlugin);
    expect(native.loadPlugins).toHaveBeenCalledWith(withPlugin);
    engine.openPlugin("lead");
    expect(native.openPlugin).toHaveBeenCalledWith(withPlugin, "lead");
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

  it("lets a send be heard while it is dragged", async () => {
    await engine.play(song);
    engine.previewSend("track", "reverb", 0.5);
    expect(browser.previewSend).toHaveBeenCalledExactlyOnceWith("track", "reverb", 0.5);
    expect(native.loadProject).toHaveBeenLastCalledWith(audioSong({ sends: { reverb: 0.5 } }));
  });
});
