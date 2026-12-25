// @vitest-environment jsdom
import "../../test/setup-react";
import { fireEvent, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PlaybackSnapshot } from "@/lib/audio/audio-engine-types";
import { useFollowPlayhead } from "./useFollowPlayhead";

const engine = vi.hoisted(() => ({
  listener: null as ((snapshot: PlaybackSnapshot) => void) | null,
}));
vi.mock("@/lib/audio/audio-engine", () => ({
  audioEngine: {
    subscribe: (listener: (snapshot: PlaybackSnapshot) => void) => {
      engine.listener = listener;
      listener({ state: "stopped", currentBeat: 0 });
      return () => {
        engine.listener = null;
      };
    },
  },
}));

const playAt = (currentBeat: number) => engine.listener!({ state: "playing", currentBeat });

describe("useFollowPlayhead", () => {
  let scroll: HTMLDivElement;
  beforeEach(() => {
    scroll = document.createElement("div");
    Object.defineProperty(scroll, "clientWidth", { value: 400 });
    renderHook(() => useFollowPlayhead({ current: scroll }, { pixelsPerBeat: 10 }));
    playAt(39);
  });

  it("turns the page when the playhead leaves the view", () => {
    playAt(40);
    expect(scroll.scrollLeft).toBe(0);
    playAt(41);
    expect(scroll.scrollLeft).toBe(390);
  });

  it("waits for a drag to end, then catches up", () => {
    fireEvent.pointerDown(document.body);
    playAt(41);
    expect(scroll.scrollLeft).toBe(0);
    fireEvent.pointerUp(document.body);
    playAt(45);
    expect(scroll.scrollLeft).toBe(430);
  });
});
