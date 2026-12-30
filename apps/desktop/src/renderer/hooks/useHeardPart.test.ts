// @vitest-environment jsdom
import "../../test/setup-react";
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEMO_PROJECT, type Project } from "@composer/song";
import { setRecordActive } from "@/lib/audio/record-lock";

type Listener = (snapshot: { state: "stopped" | "playing"; currentBeat: number }) => void;
const engine = vi.hoisted(() => ({
  listener: null as unknown,
  play: vi.fn(),
  seek: vi.fn(),
  loadProject: vi.fn(),
  setCycleConfig: vi.fn(),
  isPlaying: vi.fn(),
}));
vi.mock("@/lib/audio/audio-engine", () => ({
  audioEngine: {
    ...engine,
    subscribe: (listener: Listener) => {
      engine.listener = listener;
      return () => undefined;
    },
  },
}));

import { useHeardPart } from "./useHeardPart";

const [track] = DEMO_PROJECT.tracks;
const PART = { startBeat: 8, endBeat: 16, aloneTrackIds: [track.id] };
const emit = (state: "stopped" | "playing", currentBeat: number) =>
  act(() => (engine.listener as Listener)({ state, currentBeat }));

describe("useHeardPart", () => {
  const setup = () => renderHook(() => useHeardPart(DEMO_PROJECT, null)).result;
  beforeEach(() => {
    vi.clearAllMocks();
    engine.isPlaying.mockReturnValue(true);
  });
  afterEach(() => setRecordActive(false));

  it("plays only the part's tracks, without the cycle, and leaves the song as it is", async () => {
    const result = setup();
    await act(() => result.current.hearPart(PART));
    const [project, fromBeat] = engine.play.mock.calls[0] as [Project, number];
    expect(fromBeat).toBe(8);
    expect(project.tracks.filter(({ solo }) => solo).map(({ id }) => id)).toEqual([track.id]);
    expect(DEMO_PROJECT.tracks.some(({ solo }) => solo)).toBe(false);
    expect(engine.setCycleConfig).toHaveBeenCalledWith(false, null);
  });

  it("plays with the song as it is", async () => {
    const result = setup();
    await act(() => result.current.hearPart({ ...PART, aloneTrackIds: null }));
    expect(engine.play).toHaveBeenCalledWith({ ...DEMO_PROJECT, lengthBars: 4 }, 8);
  });

  it("forgets the part once it has ended", async () => {
    const result = setup();
    await act(() => result.current.hearPart(PART));
    emit("stopped", 8);
    emit("playing", 15.9);
    expect(result.current.heardPart).toBe(PART);
    emit("stopped", 16);
    expect(result.current.heardPart).toBeNull();
  });

  it("plays the whole song on from where the user jumps to", async () => {
    const result = setup();
    await act(() => result.current.hearPart(PART));
    act(() => result.current.seek(40));
    expect(engine.loadProject).toHaveBeenCalledWith(DEMO_PROJECT);
    expect(engine.seek).toHaveBeenCalledWith(40);
    expect(result.current.heardPart).toBeNull();
    act(() => result.current.seek(0));
    expect(engine.loadProject).toHaveBeenCalledOnce();
  });

  it("forgets a part that could not start", async () => {
    engine.isPlaying.mockReturnValue(false);
    const result = setup();
    await act(() => result.current.hearPart(PART));
    expect(result.current.heardPart).toBeNull();
  });

  it("does nothing while recording", async () => {
    setRecordActive(true);
    const result = setup();
    await act(() => result.current.hearPart(PART));
    expect(engine.play).not.toHaveBeenCalled();
    expect(result.current.heardPart).toBeNull();
    act(() => result.current.seek(4));
    expect(engine.seek).not.toHaveBeenCalled();
  });
});
