// @vitest-environment jsdom
import "../../test/setup-react";
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEMO_PROJECT } from "@/lib/project/demo";
import type { MidiKeyEvent } from "@/lib/midi/midi-keyboards";
import { useRecording } from "./useRecording";

const play = vi.fn().mockResolvedValue(undefined);
const stopPlayback = vi.fn();
const importAudioData = vi.fn();
const deleteStagedAsset = vi.fn().mockResolvedValue(undefined);
const dispatch = vi.fn();

let previewActive = false;
let trackIds = DEMO_PROJECT.selection.trackIds;
const engine = vi.hoisted(() => ({
  isPlaying: vi.fn(),
  getHeardPosition: vi.fn(),
}));

vi.mock("@/lib/audio/bounce-lock", () => ({
  isBounceActive: () => false,
}));

vi.mock("@/lib/audio/playback-engine", () => ({
  playbackEngine: {
    getCurrentBeat: () => 8,
    ...engine,
  },
}));

vi.mock("@/lib/editor/drop-import-audio", () => ({
  loadAudioDurationBeats: vi.fn().mockResolvedValue(4),
}));

vi.mock("@/hooks/usePlayback", () => ({
  usePlayback: () => ({
    isPlaying: false,
    play,
    stop: stopPlayback,
  }),
}));

vi.mock("@/hooks/useProjectStore", () => ({
  useProjectStore: () => ({
    project: { ...DEMO_PROJECT, selection: { ...DEMO_PROJECT.selection, trackIds } },
    store: { committed: DEMO_PROJECT },
    dispatch,
    projectGeneration: 1,
    isPreviewActive: previewActive,
  }),
}));

const connectKeyboard = vi.hoisted(() => vi.fn());
const keyListeners = vi.hoisted(() => new Set<(event: MidiKeyEvent) => void>());
vi.mock("@/lib/midi/midi-keyboards", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/midi/midi-keyboards")>()),
  midiKeyboards: { connect: connectKeyboard, 
    subscribe: (listener: (event: MidiKeyEvent) => void) => {
      keyListeners.add(listener);
      return () => keyListeners.delete(listener);
    },
  },
}));

describe("useRecording", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  beforeEach(() => {
    previewActive = false;
    trackIds = DEMO_PROJECT.selection.trackIds;
    play.mockClear();
    engine.isPlaying.mockReset().mockReturnValue(false);
    engine.getHeardPosition.mockReset().mockReturnValue({ beat: 8, heardAtMs: 0 });
    stopPlayback.mockClear();
    dispatch.mockClear();
    importAudioData.mockReset();
    deleteStagedAsset.mockReset();
    deleteStagedAsset.mockResolvedValue(undefined);
    importAudioData.mockResolvedValue({
      name: "recording.wav",
      assetPath: "assets/recording.wav",
      url: "composer-asset://recording",
    });
    window.composer = {
      files: {
        importAudioData,
        deleteStagedAsset,
      },
    } as unknown as typeof window.composer;
  });

  it("start/stop commits patches", async () => {
    const { AudioRecorder } = await import("@/lib/audio/audio-recorder");
    vi.spyOn(AudioRecorder.prototype, "start").mockResolvedValue(undefined);
    vi.spyOn(AudioRecorder.prototype, "stop").mockReturnValue(new Uint8Array([0, 1, 2]));

    const { result } = renderHook(() => useRecording());

    await act(async () => {
      await result.current.toggleRecording();
    });
    expect(result.current.isRecording).toBe(true);

    await act(async () => {
      await result.current.toggleRecording();
    });

    expect(importAudioData).toHaveBeenCalledOnce();
    expect(importAudioData).toHaveBeenCalledWith(
      expect.stringMatching(/^recording-\d+\.wav$/),
      expect.any(Uint8Array),
      { projectGeneration: 1 },
    );
    expect(dispatch).toHaveBeenCalledWith(
      expect.objectContaining({ type: "COMMIT_PATCHES" }),
    );
    expect(result.current.isRecording).toBe(false);
  });

  it("counts in for a bar, and keeps nothing when stopped before it ends", async () => {
    const { AudioRecorder } = await import("@/lib/audio/audio-recorder");
    engine.getHeardPosition.mockReturnValue({
      beat: 8,
      heardAtMs: performance.now() + 60_000,
    });
    vi.spyOn(AudioRecorder.prototype, "start").mockResolvedValue(undefined);
    const cancel = vi.spyOn(AudioRecorder.prototype, "cancel");

    const { result } = renderHook(() => useRecording());
    await act(() => result.current.toggleRecording());
    expect(play).toHaveBeenCalledWith(DEMO_PROJECT.timeSignature.beatsPerBar);
    expect(result.current.isRecording).toBe(true);

    await act(() => result.current.toggleRecording());
    expect(cancel).toHaveBeenCalledOnce();
    expect(importAudioData).not.toHaveBeenCalled();
    expect(result.current.isRecording).toBe(false);
    expect(result.current.recordingNotice).toBeNull();
  });

  it("joins a song already playing where it is heard once the microphone opens", async () => {
    const { AudioRecorder } = await import("@/lib/audio/audio-recorder");
    engine.isPlaying.mockReturnValue(true);
    engine.getHeardPosition.mockReturnValue({ beat: 2, heardAtMs: -500 });
    vi.spyOn(AudioRecorder.prototype, "start").mockImplementation(async () => {
      // The song moved on while the microphone opened.
      engine.getHeardPosition.mockReturnValue({ beat: 5, heardAtMs: -100 });
    });
    const stop = vi
      .spyOn(AudioRecorder.prototype, "stop")
      .mockReturnValue(new Uint8Array([0, 1, 2]));

    const { result } = renderHook(() => useRecording());
    await act(() => result.current.toggleRecording());
    await act(() => result.current.toggleRecording());

    expect(play).not.toHaveBeenCalled();
    expect(stop).toHaveBeenCalledWith(-100);
    const commit = dispatch.mock.calls
      .map(([action]) => action)
      .find((action) => action.type === "COMMIT_PATCHES");
    expect(commit.patches).toContainEqual(
      expect.objectContaining({ clip: expect.objectContaining({ startBeat: 5 }) }),
    );
  });

  it("closes the microphone when playback does not start", async () => {
    const { AudioRecorder } = await import("@/lib/audio/audio-recorder");
    engine.getHeardPosition.mockReturnValue(null);
    vi.spyOn(AudioRecorder.prototype, "start").mockResolvedValue(undefined);
    const cancel = vi.spyOn(AudioRecorder.prototype, "cancel");

    const { result } = renderHook(() => useRecording());
    await act(() => result.current.toggleRecording());

    expect(cancel).toHaveBeenCalled();
    expect(result.current.isRecording).toBe(false);
    expect(result.current.recordingNotice?.kind).toBe("error");
  });

  it("ignores a second start while device access is in flight", async () => {
    const { AudioRecorder } = await import("@/lib/audio/audio-recorder");
    let resolveStart: (() => void) | undefined;
    const startSpy = vi.spyOn(AudioRecorder.prototype, "start").mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          resolveStart = resolve;
        }),
    );
    vi.spyOn(AudioRecorder.prototype, "stop").mockReturnValue(new Uint8Array([0, 1, 2]));

    const { result } = renderHook(() => useRecording());

    await act(async () => {
      void result.current.toggleRecording();
    });
    await act(async () => {
      void result.current.toggleRecording();
    });

    expect(startSpy).toHaveBeenCalledOnce();
    await act(async () => {
      resolveStart?.();
    });
  });

  it("deletes staged assets when apply fails", async () => {
    const { AudioRecorder } = await import("@/lib/audio/audio-recorder");
    const { loadAudioDurationBeats } = await import("@/lib/editor/drop-import-audio");
    vi.spyOn(AudioRecorder.prototype, "start").mockResolvedValue(undefined);
    vi.spyOn(AudioRecorder.prototype, "stop").mockReturnValue(new Uint8Array([0, 1, 2]));
    vi.mocked(loadAudioDurationBeats).mockRejectedValueOnce(new Error("decode failed"));

    const { result } = renderHook(() => useRecording());

    await act(async () => {
      await result.current.toggleRecording();
    });
    await act(async () => {
      await result.current.toggleRecording();
    });

    expect(deleteStagedAsset).toHaveBeenCalledWith("assets/recording.wav", {
      projectGeneration: 1,
    });
    expect(dispatch).not.toHaveBeenCalledWith(
      expect.objectContaining({ type: "COMMIT_PATCHES" }),
    );
  });

  it("blocks start while preview is active", async () => {
    previewActive = true;
    const { AudioRecorder } = await import("@/lib/audio/audio-recorder");
    const startSpy = vi.spyOn(AudioRecorder.prototype, "start");

    const { result } = renderHook(() => useRecording());

    await act(async () => {
      await result.current.toggleRecording();
    });

    expect(startSpy).not.toHaveBeenCalled();
    expect(result.current.isRecording).toBe(false);
  });

  it("asks for a keyboard instead of recording nothing on a MIDI track", async () => {
    trackIds = [DEMO_PROJECT.tracks.find((track) => track.kind === "midi")!.id];
    connectKeyboard.mockResolvedValue(false);

    const { result } = renderHook(() => useRecording());
    await act(() => result.current.toggleRecording());

    expect(play).not.toHaveBeenCalled();
    expect(result.current.isRecording).toBe(false);
    expect(result.current.recordingNotice?.message).toBe(
      "No MIDI keyboard found. Connect one, or open the on-screen keyboard.",
    );
  });

  it("records the track the on-screen keyboard plays when none is selected", async () => {
    trackIds = [];
    connectKeyboard.mockResolvedValue(true);

    const { result } = renderHook(() => useRecording({ prefersMidi: true }));
    await act(() => result.current.toggleRecording());
    for (const listener of keyListeners) {
      listener({ type: "down", pitch: 60, velocity: 90, atMs: 0 });
    }
    engine.getHeardPosition.mockReturnValue({ beat: 9, heardAtMs: 0 });
    await act(() => result.current.toggleRecording());

    expect(importAudioData).not.toHaveBeenCalled();
    const midiTrack = DEMO_PROJECT.tracks.find((track) => track.kind === "midi");
    expect(dispatch).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "COMMIT_PATCHES",
        patches: [expect.objectContaining({ type: "addMidiClip", trackId: midiTrack!.id })],
      }),
    );
  });

  it("leaves no clip when nothing was played", async () => {
    trackIds = [DEMO_PROJECT.tracks.find((track) => track.kind === "midi")!.id];
    connectKeyboard.mockResolvedValue(true);

    const { result } = renderHook(() => useRecording());
    await act(() => result.current.toggleRecording());
    await act(() => result.current.toggleRecording());

    expect(dispatch).not.toHaveBeenCalled();
    expect(result.current.isRecording).toBe(false);
  });
});
