import { createTrackInsert } from "@composer/song/track-inserts";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { AudioEngine, PlaybackSnapshot } from "./audio-engine-types";
import type { NativeEngine } from "./native-engine";
import { audioSong } from "./native-test-song";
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
const withDevice = audioSong({ inserts: [createTrackInsert("compressor")] });

describe("SwitchingEngine", () => {
  let browser: ReturnType<typeof fakeEngine>;
  let native: ReturnType<typeof fakeEngine>;
  let engine: SwitchingEngine;
  let fail: (beat: number) => void;

  beforeEach(() => {
    browser = fakeEngine(1);
    native = fakeEngine(2);
    engine = new SwitchingEngine(browser as unknown as AudioEngine, (onFailure) => {
      fail = onFailure;
      return native as unknown as NativeEngine;
    });
    engine.setNativeEnabled(true);
  });

  it("uses the browser's engine unless the native one is on and can play the song", async () => {
    await engine.play(withDevice, 3);
    expect(browser.play).toHaveBeenCalledWith(withDevice, 3, undefined);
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
    engine.loadProject(withDevice);
    expect(native.stop).toHaveBeenCalled();
    expect(browser.play).toHaveBeenCalledExactlyOnceWith(withDevice, 2);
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
    fail(5);
    expect(browser.play).toHaveBeenCalledExactlyOnceWith(song, 5);
    await engine.play(song);
    expect(native.play).toHaveBeenCalledOnce();
  });
});
