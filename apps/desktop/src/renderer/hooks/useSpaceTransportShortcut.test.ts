// @vitest-environment jsdom
import "../../test/setup-react";
import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEMO_PROJECT } from "@composer/song";
import { useSpaceTransportShortcut } from "./useSpaceTransportShortcut";

const {
  play,
  stop,
  isPlaying,
  getCurrentBeat,
  setCycleConfig,
  requestRecordStop,
  locks,
} = vi.hoisted(() => {
  const play = vi.fn().mockResolvedValue(undefined);
  const stop = vi.fn();
  const isPlaying = vi.fn(() => false);
  const getCurrentBeat = vi.fn(() => 0);
  const setCycleConfig = vi.fn();
  const requestRecordStop = vi.fn();
  const locks = {
    bounceActive: false,
    recordActive: false,
  };
  return {
    play,
    stop,
    isPlaying,
    getCurrentBeat,
    setCycleConfig,
    requestRecordStop,
    locks,
  };
});

vi.mock("@/lib/audio/bounce-lock", () => ({
  isBounceActive: () => locks.bounceActive,
}));

vi.mock("@/lib/audio/record-lock", () => ({
  isRecordActive: () => locks.recordActive,
  requestRecordStop,
}));

vi.mock("@/lib/audio/playback-engine", () => ({
  playbackEngine: {
    play,
    stop,
    isPlaying,
    getCurrentBeat,
    setCycleConfig,
  },
}));

vi.mock("./useArrangementSession", () => ({
  useArrangementSession: () => ({
    cycleEnabled: false,
    cycleRange: null,
  }),
}));

vi.mock("./useProjectStore", () => ({
  useProjectStore: () => ({
    project: DEMO_PROJECT,
  }),
}));

function spaceKey(target: EventTarget = document.body) {
  const event = new KeyboardEvent("keydown", {
    key: " ",
    bubbles: true,
    repeat: false,
  });
  Object.defineProperty(event, "target", { value: target });
  act(() => {
    window.dispatchEvent(event);
  });
  return event;
}

describe("useSpaceTransportShortcut", () => {
  beforeEach(() => {
    play.mockClear();
    stop.mockClear();
    requestRecordStop.mockClear();
    isPlaying.mockReturnValue(false);
    locks.bounceActive = false;
    locks.recordActive = false;
    getCurrentBeat.mockReturnValue(0);
  });

  it("starts playback when transport is stopped", () => {
    renderHook(() => useSpaceTransportShortcut());

    spaceKey();

    expect(play).toHaveBeenCalledWith(DEMO_PROJECT, 0);
    expect(stop).not.toHaveBeenCalled();
  });

  it("stops playback when transport is already playing", () => {
    isPlaying.mockReturnValue(true);
    renderHook(() => useSpaceTransportShortcut());

    spaceKey();

    expect(stop).toHaveBeenCalledTimes(1);
    expect(play).not.toHaveBeenCalled();
  });

  it("requests record stop when recording is active", () => {
    locks.recordActive = true;
    renderHook(() => useSpaceTransportShortcut());

    spaceKey();

    expect(requestRecordStop).toHaveBeenCalledTimes(1);
    expect(play).not.toHaveBeenCalled();
    expect(stop).not.toHaveBeenCalled();
  });

  it("does nothing when Space is pressed in an editable target", () => {
    renderHook(() => useSpaceTransportShortcut());
    const input = document.createElement("input");
    document.body.appendChild(input);

    spaceKey(input);

    expect(play).not.toHaveBeenCalled();
    expect(stop).not.toHaveBeenCalled();
    input.remove();
  });

  it("does nothing while bounce is active", () => {
    locks.bounceActive = true;
    renderHook(() => useSpaceTransportShortcut());

    spaceKey();

    expect(play).not.toHaveBeenCalled();
    expect(stop).not.toHaveBeenCalled();
  });
});