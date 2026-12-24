// @vitest-environment jsdom
import "../../test/setup-react";
import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createInitialStore, DEMO_PROJECT } from "@composer/song";
import { usePlayback } from "./usePlayback";

const {
  play,
  stop,
  seek,
  loadProject,
  applyMix,
  setCycleConfig,
  getCurrentBeat,
  engineMocks,
} = vi.hoisted(() => {
  let subscribeCb:
    | ((snapshot: { state: "stopped" | "playing" }) => void)
    | null = null;
  const play = vi.fn().mockResolvedValue(undefined);
  const stop = vi.fn();
  const seek = vi.fn();
  const loadProject = vi.fn().mockResolvedValue(undefined);
  const applyMix = vi.fn();
  const setCycleConfig = vi.fn();
  const getCurrentBeat = vi.fn(() => 4);
  const engineMocks = {
    get subscribeCb() {
      return subscribeCb;
    },
    setSubscribeCb(cb: typeof subscribeCb) {
      subscribeCb = cb;
    },
    clearSubscribeCb() {
      subscribeCb = null;
    },
  };
  return {
    play,
    stop,
    seek,
    loadProject,
    applyMix,
    setCycleConfig,
    getCurrentBeat,
    engineMocks,
  };
});

const mockSession = {
  cycleEnabled: false,
  cycleRange: null,
  clipHeardAsRecorded: null as string | null,
};
let mockStore = createInitialStore(DEMO_PROJECT);
const mockProject = DEMO_PROJECT;

vi.mock("@/lib/audio/playback-engine", () => ({
  playbackEngine: {
    subscribe: (cb: (snapshot: { state: "stopped" | "playing" }) => void) => {
      engineMocks.setSubscribeCb(cb);
      return () => {
        engineMocks.clearSubscribeCb();
      };
    },
    loadProject,
    applyMix,
    setCycleConfig,
    play,
    stop,
    seek,
    getCurrentBeat,
  },
}));

vi.mock("./useArrangementSession", () => ({
  useArrangementSession: () => mockSession,
}));

vi.mock("./useProjectStore", () => ({
  useProjectContent: () => ({
    project: mockProject,
    store: mockStore,
  }),
}));

describe("usePlayback", () => {
  beforeEach(() => {
    play.mockClear();
    stop.mockClear();
    seek.mockClear();
    loadProject.mockClear();
    applyMix.mockClear();
    setCycleConfig.mockClear();
    getCurrentBeat.mockReturnValue(4);
    mockStore = createInitialStore(DEMO_PROJECT);
    engineMocks.clearSubscribeCb();
  });

  it("reflects playing state from the playback engine subscription", () => {
    const { result } = renderHook(() => usePlayback());

    expect(result.current.isPlaying).toBe(false);

    act(() => {
      engineMocks.subscribeCb?.({ state: "playing" });
    });

    expect(result.current.isPlaying).toBe(true);
    expect(result.current.state).toBe("playing");
  });

  it("calls playbackEngine.play with the project and resolved start beat", () => {
    getCurrentBeat.mockReturnValue(8);
    const { result } = renderHook(() => usePlayback());

    act(() => {
      result.current.play();
    });

    expect(play).toHaveBeenCalledWith(mockProject, 8, 0);
  });

  it("plays a clip with its recorded timing while comparing", () => {
    const { rerender } = renderHook(() => usePlayback());
    expect(loadProject).toHaveBeenCalledTimes(1);
    mockSession.clipHeardAsRecorded = "any";
    rerender();
    mockSession.clipHeardAsRecorded = null;
    rerender();
    expect(loadProject).toHaveBeenCalledTimes(3);
  });

  it("forwards stop and seek to the playback engine", () => {
    const { result } = renderHook(() => usePlayback());

    act(() => {
      result.current.stop();
    });
    expect(stop).toHaveBeenCalledTimes(1);

    act(() => {
      result.current.seek(16);
    });
    expect(seek).toHaveBeenCalledWith(16);
  });

  it("hands content edits to the engine without stopping playback", () => {
    const { result, rerender } = renderHook(() => usePlayback());

    act(() => {
      engineMocks.subscribeCb?.({ state: "playing" });
    });
    expect(result.current.isPlaying).toBe(true);
    loadProject.mockClear();

    mockStore = createInitialStore({
      ...DEMO_PROJECT,
      tracks: DEMO_PROJECT.tracks.map((track, index) =>
        index === 0 ? { ...track, name: "Renamed while playing" } : track,
      ),
    });
    rerender();

    expect(loadProject).toHaveBeenCalledTimes(1);
    expect(stop).not.toHaveBeenCalled();
    expect(result.current.isPlaying).toBe(true);
  });
});