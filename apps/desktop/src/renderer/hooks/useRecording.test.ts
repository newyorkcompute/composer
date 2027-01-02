// @vitest-environment jsdom
import { barBeats } from "@composer/song/time-signature";
import "../../test/setup-react";
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEMO_PROJECT } from "@composer/song/demo";
import {
  applyPatches,
  createEmptyAudioTrack,
  createEmptyMidiTrack,
  takeChoice,
  type Project,
} from "@composer/song";
import { withTimeSignature } from "@composer/song/change-time-signature";
import type { MidiKeyEvent } from "@/lib/midi/midi-keyboards";
import { setDictationRelease } from "@/lib/audio/dictation-lock";
import { useNoticeToast } from "@/hooks/useNoticeToast";
import { useRecording } from "./useRecording";

const play = vi.fn().mockResolvedValue(undefined);
const stopPlayback = vi.fn();
const importAudioData = vi.fn();
const deleteStagedAsset = vi.fn().mockResolvedValue(undefined);
const dispatch = vi.fn();

/** Counting on past the cycle, which here is 4 beats long and starts at beat 8. */
function heardAt(unwrappedBeat: number, heardAtMs: number) {
  const beat = unwrappedBeat < 12 ? unwrappedBeat : 8 + ((unwrappedBeat - 8) % 4);
  return { beat, unwrappedBeat, heardAtMs };
}

const { countFeature } = vi.hoisted(() => ({ countFeature: vi.fn() }));
vi.mock("@/lib/count-feature", () => ({ countFeature }));

let committed: Project = DEMO_PROJECT;
let previewActive = false;
let trackIds = DEMO_PROJECT.selection.trackIds;
const engine = vi.hoisted(() => ({
  isPlaying: vi.fn(),
  getHeardPosition: vi.fn(),
  getActiveCycle: vi.fn(),
  silenceClip: vi.fn(),
  subscribe: vi.fn(),
  setInputTrack: vi.fn(),
}));

vi.mock("@/lib/audio/bounce-lock", () => ({
  isBounceActive: () => false,
}));

vi.mock("@/lib/audio/audio-engine", () => ({
  setInputTrack: engine.setInputTrack,
  audioEngine: {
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
    project: { ...committed, selection: { ...committed.selection, trackIds } },
    store: { committed },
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

vi.mock("@/hooks/useNoticeToast", () => ({ useNoticeToast: vi.fn() }));
const shownNotice = () => vi.mocked(useNoticeToast).mock.lastCall?.[1] ?? null;

describe("useRecording", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  beforeEach(() => {
    countFeature.mockReset();
    previewActive = false;
    trackIds = DEMO_PROJECT.selection.trackIds;
    play.mockClear();
    engine.isPlaying.mockReset().mockReturnValue(false);
    engine.getHeardPosition.mockReset().mockReturnValue(heardAt(8, 0));
    engine.getActiveCycle.mockReset().mockReturnValue(null);
    engine.silenceClip.mockReset();
    engine.subscribe.mockReset().mockReturnValue(() => undefined);
    committed = DEMO_PROJECT;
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
      "Recording 1.wav",
      expect.any(Uint8Array),
      { projectGeneration: 1 },
    );
    expect(dispatch).toHaveBeenCalledWith(
      expect.objectContaining({ type: "COMMIT_PATCHES" }),
    );
    expect(result.current.isRecording).toBe(false);
  });

  it("takes the microphone from dictation before it opens it", async () => {
    const { AudioRecorder } = await import("@/lib/audio/audio-recorder");
    const start = vi.spyOn(AudioRecorder.prototype, "start").mockResolvedValue(undefined);
    const release = vi.fn(() => expect(start).not.toHaveBeenCalled());
    setDictationRelease(release);

    const { result } = renderHook(() => useRecording());
    await act(() => result.current.toggleRecording());
    setDictationRelease(null);

    expect(release).toHaveBeenCalledOnce();
    expect(start).toHaveBeenCalledOnce();
  });

  it("keeps what was recorded when the microphone is unplugged, and says so", async () => {
    const { AudioRecorder } = await import("@/lib/audio/audio-recorder");
    const start = vi.spyOn(AudioRecorder.prototype, "start").mockResolvedValue(undefined);
    vi.spyOn(AudioRecorder.prototype, "stop").mockReturnValue(new Uint8Array([0, 1, 2]));

    const { result } = renderHook(() => useRecording());
    await act(() => result.current.toggleRecording());
    await act(async () => start.mock.calls[0]![0]!());

    expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({ type: "COMMIT_PATCHES" }));
    expect(result.current.isRecording).toBe(false);
    expect(shownNotice()?.message).toMatch(/microphone was disconnected/);
    expect(countFeature).toHaveBeenCalledExactlyOnceWith("audio recording");
  });

  it("keeps what was recorded when the song reaches its end", async () => {
    const { AudioRecorder } = await import("@/lib/audio/audio-recorder");
    vi.spyOn(AudioRecorder.prototype, "start").mockResolvedValue(undefined);
    vi.spyOn(AudioRecorder.prototype, "stop").mockReturnValue(new Uint8Array([0, 1, 2]));
    const { result } = renderHook(() => useRecording());
    await act(() => result.current.toggleRecording());

    engine.getHeardPosition.mockReturnValue(null);
    act(() => engine.subscribe.mock.lastCall![0]({ state: "stopped" }));
    expect(AudioRecorder.prototype.stop).not.toHaveBeenCalled();

    await waitFor(() => expect(result.current.isRecording).toBe(false));
    expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({ type: "COMMIT_PATCHES" }));
  });

  it("does not record when the microphone is unplugged before recording begins", async () => {
    const { AudioRecorder } = await import("@/lib/audio/audio-recorder");
    vi.spyOn(AudioRecorder.prototype, "start").mockImplementation(async (onMicrophoneLost) =>
      onMicrophoneLost?.(),
    );

    const { result } = renderHook(() => useRecording());
    await act(() => result.current.toggleRecording());

    expect(result.current.isRecording).toBe(false);
    expect(shownNotice()?.message).toMatch(/microphone was disconnected/);
  });

  it("counts in for a bar, and keeps nothing when stopped before it ends", async () => {
    const { AudioRecorder } = await import("@/lib/audio/audio-recorder");
    engine.getHeardPosition.mockReturnValue(heardAt(8, performance.now() + 60_000));
    vi.spyOn(AudioRecorder.prototype, "start").mockResolvedValue(undefined);
    const cancel = vi.spyOn(AudioRecorder.prototype, "cancel");

    const { result } = renderHook(() => useRecording());
    await act(() => result.current.toggleRecording());
    expect(play).toHaveBeenCalledWith(barBeats(DEMO_PROJECT.timeSignature));
    expect(result.current.isRecording).toBe(true);

    await act(() => result.current.toggleRecording());
    expect(cancel).toHaveBeenCalledOnce();
    expect(importAudioData).not.toHaveBeenCalled();
    expect(result.current.isRecording).toBe(false);
    expect(shownNotice()).toBeNull();
  });

  it("joins a song already playing where it is heard once the microphone opens", async () => {
    const { AudioRecorder } = await import("@/lib/audio/audio-recorder");
    engine.isPlaying.mockReturnValue(true);
    engine.getHeardPosition.mockReturnValue(heardAt(2, -500));
    vi.spyOn(AudioRecorder.prototype, "start").mockImplementation(async () => {
      // The song moved on while the microphone opened.
      engine.getHeardPosition.mockReturnValue(heardAt(5, -100));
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

  it("is heard through the track it goes on, whatever is selected while it starts", async () => {
    const { AudioRecorder } = await import("@/lib/audio/audio-recorder");
    vi.spyOn(AudioRecorder.prototype, "start").mockResolvedValue(undefined);
    const [voice, guitar] = [createEmptyAudioTrack("Voice"), createEmptyAudioTrack("Guitar")];
    committed = { ...committed, tracks: [voice, guitar] };
    trackIds = [voice.id];

    const { result, rerender } = renderHook(() => useRecording());
    play.mockImplementationOnce(async () => {
      trackIds = [guitar.id];
      rerender();
    });
    await act(() => result.current.toggleRecording());

    expect(engine.setInputTrack).toHaveBeenLastCalledWith(voice.id);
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
    expect(shownNotice()?.kind).toBe("error");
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
    expect(shownNotice()?.message).toBe(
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
    engine.getHeardPosition.mockReturnValue(heardAt(9, 0));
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

  it("leaves the drums that go on steps out of a new clip", async () => {
    trackIds = [];
    connectKeyboard.mockResolvedValue(true);
    const stepRecording = {
      begin: vi.fn(() => true),
      covers: vi.fn(() => true),
      end: vi.fn(() => 2),
      cancel: vi.fn(),
    };

    const { result } = renderHook(() => useRecording({ prefersMidi: true, stepRecording }));
    await act(() => result.current.toggleRecording());
    for (const listener of keyListeners) {
      listener({ type: "down", pitch: 36, velocity: 90, atMs: 0 });
    }
    engine.getHeardPosition.mockReturnValue(heardAt(9, 0));
    await act(() => result.current.toggleRecording());

    expect(stepRecording.end).toHaveBeenCalledOnce();
    expect(dispatch).not.toHaveBeenCalled();
    expect(countFeature).toHaveBeenCalledWith("midi recording");
    expect(shownNotice()).toBeNull();
  });

  it("ends a note that began before the steps where its key comes up", async () => {
    trackIds = [];
    connectKeyboard.mockResolvedValue(true);
    const stepRecording = {
      begin: () => true,
      covers: (beat: number) => beat >= 10,
      end: () => 0,
      cancel: vi.fn(),
    };

    const { result } = renderHook(() => useRecording({ prefersMidi: true, stepRecording }));
    await act(() => result.current.toggleRecording());
    const key = (type: "down" | "up", beat: number) => {
      engine.getHeardPosition.mockReturnValue(heardAt(beat, 0));
      for (const listener of keyListeners) listener({ type, pitch: 36, velocity: 90, atMs: 0 });
    };
    key("down", 9);
    key("up", 10.5);
    engine.getHeardPosition.mockReturnValue(heardAt(12, 0));
    await act(() => result.current.toggleRecording());

    const patches = dispatch.mock.calls.flatMap(([action]) => action.patches ?? []);
    const notes = patches.flatMap((patch) => patch.clip?.notes ?? []);
    expect(notes).toEqual([expect.objectContaining({ startBeat: 9, durationBeats: 1.5 })]);
    expect(stepRecording.cancel).not.toHaveBeenCalled();
  });

  it("drops the drums of a recording that stops during the count-in", async () => {
    trackIds = [];
    connectKeyboard.mockResolvedValue(true);
    const stepRecording = {
      begin: () => true,
      covers: () => true,
      end: vi.fn(() => 0),
      cancel: vi.fn(),
    };
    engine.getHeardPosition.mockReturnValue(heardAt(8, performance.now() + 60_000));

    const { result } = renderHook(() => useRecording({ prefersMidi: true, stepRecording }));
    await act(() => result.current.toggleRecording());
    await act(() => result.current.toggleRecording());

    expect(stepRecording.cancel).toHaveBeenCalledOnce();
    expect(dispatch).not.toHaveBeenCalled();
  });

  it("keeps a take when a new time signature moves the end of the song before it", async () => {
    trackIds = [];
    connectKeyboard.mockResolvedValue(true);
    committed = { ...DEMO_PROJECT, tracks: [createEmptyMidiTrack("Keys")], sections: [], lengthBars: 4 };
    engine.getHeardPosition.mockReturnValue({ beat: 14.5, unwrappedBeat: 14.5, heardAtMs: 0 });

    const { result, rerender } = renderHook(() => useRecording({ prefersMidi: true }));
    await act(() => result.current.toggleRecording());
    for (const listener of keyListeners) {
      listener({ type: "down", pitch: 60, velocity: 90, atMs: 0 });
    }
    // Four bars of 7/8 end at beat 14.
    committed = withTimeSignature(committed, { beatsPerBar: 7, beatUnit: 8 });
    rerender();
    engine.getHeardPosition.mockReturnValue({ beat: 15.5, unwrappedBeat: 15.5, heardAtMs: 0 });
    await act(() => result.current.toggleRecording());

    expect(shownNotice()).toBeNull();
    const [{ patches }] = dispatch.mock.calls.find(([{ type }]) => type === "COMMIT_PATCHES")!;
    const song = applyPatches(committed, patches);
    expect(song.tracks[0]!.clips).toEqual([
      expect.objectContaining({ startBeat: 14.5, durationBeats: 3 }),
    ]);
    expect(song.lengthBars).toBe(5);
  });

  it("makes room for a take when the time signature changes while it is saved", async () => {
    const { AudioRecorder } = await import("@/lib/audio/audio-recorder");
    vi.spyOn(AudioRecorder.prototype, "start").mockResolvedValue(undefined);
    vi.spyOn(AudioRecorder.prototype, "stop").mockReturnValue(new Uint8Array([0, 1, 2]));
    trackIds = [];
    committed = { ...DEMO_PROJECT, tracks: [], sections: [], lengthBars: 4 };
    engine.getHeardPosition.mockReturnValue({ beat: 14.5, unwrappedBeat: 14.5, heardAtMs: 0 });
    const saved = await importAudioData();
    let finishSaving = () => {};
    importAudioData.mockReturnValue(
      new Promise((resolve) => {
        finishSaving = () => resolve(saved);
      }),
    );

    const { result, rerender } = renderHook(() => useRecording());
    await act(() => result.current.toggleRecording());
    let stopped = Promise.resolve();
    act(() => {
      stopped = result.current.toggleRecording();
    });
    // Four bars of 2/4 end at beat 8.
    committed = withTimeSignature(committed, { beatsPerBar: 2, beatUnit: 4 });
    rerender();
    await act(async () => {
      finishSaving();
      await stopped;
    });

    const [{ patches }] = dispatch.mock.calls.find(([{ type }]) => type === "COMMIT_PATCHES")!;
    const song = applyPatches(committed, patches);
    const [clip] = song.tracks[0]!.clips;
    expect(clip!.startBeat).toBe(14.5);
    expect(song.lengthBars * 2).toBeGreaterThanOrEqual(clip!.startBeat + clip!.durationBeats);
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

  describe("over a cycle", () => {
    const CYCLE = { startBeat: 8, endBeat: 12 };
    const MS_PER_BEAT = 60_000 / DEMO_PROJECT.tempo;
    const passMs = 4 * MS_PER_BEAT;

    async function recordBeats(beats: number, { prefersMidi = false, during = () => {} } = {}) {
      const { result } = renderHook(() => useRecording({ prefersMidi }));
      engine.getHeardPosition.mockReturnValue(heardAt(8, 0));
      await act(() => result.current.toggleRecording());
      during();
      engine.getHeardPosition.mockReturnValue(heardAt(8 + beats, beats * MS_PER_BEAT));
      await act(() => result.current.toggleRecording());
      const commits = dispatch.mock.calls.filter(([{ type }]) => type === "COMMIT_PATCHES");
      dispatch.mockClear();
      for (const [{ patches }] of commits) committed = applyPatches(committed, patches);
      return result;
    }

    const clipsOf = (trackId: string) =>
      committed.tracks.find(({ id }) => id === trackId)!.clips;

    beforeEach(async () => {
      engine.getActiveCycle.mockReturnValue(CYCLE);
      const { AudioRecorder } = await import("@/lib/audio/audio-recorder");
      vi.spyOn(AudioRecorder.prototype, "start").mockResolvedValue(undefined);
      vi.spyOn(AudioRecorder.prototype, "stopInStretches").mockImplementation((stretches) =>
        stretches.map(() => new Uint8Array([0])),
      );
      let files = 0;
      importAudioData.mockImplementation(async () => {
        files += 1;
        return { name: "recording.wav", assetPath: `assets/${files}.wav`, url: "" };
      });
      const track = { ...createEmptyAudioTrack("Voice"), id: "voice" };
      committed = { ...DEMO_PROJECT, tracks: [...DEMO_PROJECT.tracks, track] };
      trackIds = ["voice"];
    });

    it("puts each pass in one clip as a take, and adds to them next time", async () => {
      const { AudioRecorder } = await import("@/lib/audio/audio-recorder");
      await recordBeats(12.5);
      // The half beat before Stop is not worth a take.
      const [stretches] = vi.mocked(AudioRecorder.prototype.stopInStretches).mock.calls[0]!;
      expect(stretches.map(({ startMs }) => Math.round(startMs))).toEqual(
        [0, passMs, 2 * passMs].map(Math.round),
      );
      const [clip] = clipsOf("voice");
      expect(clip).toMatchObject({ startBeat: 8, durationBeats: 4, assetPath: "assets/3.wav" });
      expect(takeChoice(clip!)).toEqual({ numbers: [1, 2, 3], playing: 3, heard: [3] });
      expect(shownNotice()?.message).toContain("3 takes");

      engine.silenceClip.mockClear();
      await recordBeats(4);
      expect(engine.silenceClip.mock.calls).toEqual([[clip!.id], [null]]);
      expect(clipsOf("voice")).toHaveLength(1);
      expect(takeChoice(clipsOf("voice")[0]!)).toEqual({ numbers: [1, 2, 3, 4], playing: 4, heard: [4] });
    });

    it("throws away every file when one take cannot be saved", async () => {
      importAudioData
        .mockResolvedValueOnce({ name: "a.wav", assetPath: "assets/a.wav", url: "" })
        .mockRejectedValueOnce(new Error("disk full"));
      await recordBeats(8);
      expect(deleteStagedAsset).toHaveBeenCalledWith("assets/a.wav", { projectGeneration: 1 });
      expect(clipsOf("voice")).toHaveLength(0);
      expect(shownNotice()?.message).toBe("disk full");
    });

    it("keeps the notes of each pass apart", async () => {
      const midiTrack = DEMO_PROJECT.tracks.find((track) => track.kind === "midi")!;
      trackIds = [midiTrack.id];
      connectKeyboard.mockResolvedValue(true);
      const press = (pitch: number, from: number, until: number) => {
        for (const [type, beat] of [["down", from], ["up", until]] as const) {
          engine.getHeardPosition.mockReturnValue(heardAt(beat, 0));
          for (const listener of keyListeners) listener({ type, pitch, velocity: 90, atMs: 0 });
        }
      };
      await recordBeats(8, {
        during: () => {
          press(60, 9, 10);
          press(62, 13, 14);
        },
      });
      const clip = clipsOf(midiTrack.id).at(-1)!;
      expect(clip).toMatchObject({
        startBeat: 8,
        durationBeats: 4,
        notes: [{ pitch: 62, startBeat: 9, durationBeats: 1 }],
        otherTakes: [{ number: 1, notes: [{ pitch: 60, startBeat: 9 }] }],
      });
    });
  });
});
