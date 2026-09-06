// @vitest-environment jsdom
import "../../test/setup-react";
import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEMO_PROJECT } from "@/lib/project/demo";
import { useRecording } from "./useRecording";

const play = vi.fn().mockResolvedValue(undefined);
const stopPlayback = vi.fn();
const importAudioData = vi.fn();
const deleteStagedAsset = vi.fn().mockResolvedValue(undefined);
const dispatch = vi.fn();

let previewActive = false;

vi.mock("@/lib/audio/bounce-lock", () => ({
  isBounceActive: () => false,
}));

vi.mock("@/lib/audio/playback-engine", () => ({
  playbackEngine: {
    getCurrentBeat: () => 8,
    isPlaying: () => false,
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
    project: DEMO_PROJECT,
    store: { committed: DEMO_PROJECT },
    dispatch,
    projectGeneration: 1,
    isPreviewActive: previewActive,
  }),
}));

describe("useRecording", () => {
  beforeEach(() => {
    previewActive = false;
    play.mockClear();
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
    vi.restoreAllMocks();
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
});
