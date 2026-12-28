// @vitest-environment jsdom
import "../../test/setup-react";
import { act, renderHook } from "@testing-library/react";
import { useReducer } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  createEmptyAudioTrack,
  createEmptyMidiTrack,
  createInitialStore,
  DEFAULT_AUDIO_CLIP_FIELDS,
  EMPTY_PROJECT,
  projectReducer,
  resolveProject,
  type AudioClip,
  type MidiClip,
  type Project,
  type ProjectStore,
  type StoreAction,
} from "@composer/song";
import { splitAudioClipAtBeat } from "@composer/song/clip-edit";
import type { SongExportOptions } from "@/lib/audio/song-export";
import { resolveClipGroupItems } from "@/lib/editor/clip-group";

const { exportStems, decodeChannels } = vi.hoisted(() => ({
  exportStems: vi.fn(),
  decodeChannels: vi.fn(),
}));
vi.mock("@/lib/audio/audio-engine", () => ({ audioEngine: { exportStems } }));
vi.mock("@/lib/music/decode-asset-channels", () => ({ decodeChannels }));

let context: {
  project: Project;
  store: ProjectStore;
  dispatch: (action: StoreAction) => void;
  projectGeneration: number;
};
vi.mock("./useProjectStore", () => ({ useProjectStore: () => context }));

import { useJoinAndBounce } from "./useJoinAndBounce";

const SAMPLE_RATE = 44_100;
/** At 120 BPM. */
const FRAMES_PER_BEAT = SAMPLE_RATE / 2;

const drums = createEmptyAudioTrack("Drums");
const bass = createEmptyMidiTrack("Bass");
const loop: AudioClip = {
  ...DEFAULT_AUDIO_CLIP_FIELDS,
  ...{ id: "loop", trackId: drums.id, name: "Loop", startBeat: 4, durationBeats: 4 },
  ...{ assetPath: "assets/loop.wav", locked: false },
};
const louder: AudioClip = { ...loop, id: "louder", name: "Louder", startBeat: 8, gain: 2 };
const riff = (id: string, startBeat: number): MidiClip => ({
  ...{ id, trackId: bass.id, name: id, startBeat, durationBeats: 4, locked: false },
  notes: [{ id: `note-${id}`, pitch: 40, startBeat, durationBeats: 1, velocity: 90 }],
});

const importAudioData = vi.fn();
const deleteStagedAsset = vi.fn(async () => undefined);

function open(project: Partial<Project>) {
  const song = { ...EMPTY_PROJECT, ...project };
  const { result } = renderHook(() => {
    const [store, dispatch] = useReducer(projectReducer, song, createInitialStore);
    context = { store, dispatch, project: resolveProject(store), projectGeneration: 3 };
    return useJoinAndBounce();
  });
  const joinAll = () => {
    const clipIds = context.project.tracks.flatMap(({ clips }) => clips.map(({ id }) => id));
    return result.current.joinClips(resolveClipGroupItems(context.project, context.store, clipIds));
  };
  return { result, joinAll };
}

const clipsOf = (trackId: string) =>
  context.project.tracks.find(({ id }) => id === trackId)!.clips;

beforeEach(() => {
  vi.clearAllMocks();
  Object.assign(window, { composer: { files: { importAudioData, deleteStagedAsset } } });
  importAudioData.mockResolvedValue({ assetPath: "assets/rendered.wav" });
  exportStems.mockResolvedValue([
    { wav: new Uint8Array(4), missingAssets: [], effectWarnings: [] },
  ]);
  decodeChannels.mockResolvedValue([0, 1].map(() => new Float32Array(20 * FRAMES_PER_BEAT)));
});

describe("joinClips", () => {
  it("joins the clips of each track in one undo step, without new files where it can", async () => {
    const { left, right } = splitAudioClipAtBeat(loop, 6)!;
    const { joinAll } = open({
      tracks: [
        { ...drums, clips: [left, right] },
        { ...bass, clips: [riff("a", 0), riff("b", 8)] },
      ],
    });
    await act(joinAll);

    expect(clipsOf(drums.id)).toEqual([{ ...loop, loopLengthBeats: undefined }]);
    expect(clipsOf(bass.id)).toMatchObject([{ id: "a", startBeat: 0, durationBeats: 12 }]);
    expect(context.project.selection.clipIds).toEqual(["loop", "a"]);
    expect(context.store.past).toHaveLength(1);
    expect(importAudioData).not.toHaveBeenCalled();
  });

  it("renders clips that differ, and keeps what is louder than a file can hold", async () => {
    const heard = new Float32Array(20 * FRAMES_PER_BEAT);
    heard[4 * FRAMES_PER_BEAT] = -1.6;
    decodeChannels.mockResolvedValue([heard, heard]);
    const track = { ...drums, volume: 0.3, pan: 1, clips: [loop, louder] };
    const { joinAll } = open({ tracks: [track] });
    await act(joinAll);

    const [rendered, options] = exportStems.mock.calls[0] as [Project, SongExportOptions];
    // Only what the clips do themselves is rendered. The track does the rest again on playback.
    expect(rendered.tracks).toMatchObject([
      { volume: Math.SQRT2, pan: 0, inserts: [], automation: [], clips: [loop, louder] },
    ]);
    expect(options.stemFormat).toBe("float32");
    const [, wav] = importAudioData.mock.calls[0] as [string, Uint8Array];
    expect(new DataView(wav.buffer).getInt16(44, true)).toBe(-0x8000);
    expect(wav.byteLength).toBe(44 + 8 * FRAMES_PER_BEAT * 4);
    expect(clipsOf(drums.id)).toMatchObject([
      { name: "Loop", startBeat: 4, durationBeats: 8, assetPath: "assets/rendered.wav" },
    ]);
    expect((clipsOf(drums.id)[0] as AudioClip).gain).toBeCloseTo(1.6);
  });

  it("keeps audio made from a Splice sound recognizable", async () => {
    const assetPath = "assets/splice/kick.wav";
    const { joinAll } = open({ tracks: [{ ...drums, clips: [loop, { ...louder, assetPath }] }] });
    await act(joinAll);
    expect(importAudioData.mock.calls[0]![2]).toEqual({ projectGeneration: 3, madeFrom: assetPath });
  });

  it("refuses to swallow a crossfade with a clip that stays", async () => {
    const other = { ...loop, id: "other", startBeat: 7, assetPath: "assets/other.wav" };
    const { result } = open({ tracks: [{ ...drums, clips: [loop, other, { ...louder, startBeat: 12 }] }] });
    const ids = [loop.id, louder.id];
    await act(() =>
      result.current.joinClips(resolveClipGroupItems(context.project, context.store, ids)),
    );
    expect(result.current.status).toMatch(/crossfades with a clip that isn’t selected/);
    expect(clipsOf(drums.id)).toHaveLength(3);
    expect(deleteStagedAsset).toHaveBeenCalled();
  });

  it("changes nothing when a file is missing, and says so", async () => {
    exportStems.mockResolvedValue([
      { wav: new Uint8Array(4), missingAssets: ["assets/loop.wav"], effectWarnings: [] },
    ]);
    const { result, joinAll } = open({ tracks: [{ ...drums, clips: [loop, louder] }] });
    await act(joinAll);
    expect(result.current.status).toBe(
      "Could not join these clips. Some of its audio files are missing.",
    );
    expect(context.store.past).toHaveLength(0);
  });
});

describe("bounceTrack", () => {
  const song = { lengthBars: 2, tracks: [{ ...bass, clips: [riff("a", 4)] }] };

  it("keeps the sound until it has faded", async () => {
    const heard = new Float32Array(20 * FRAMES_PER_BEAT);
    heard[9 * FRAMES_PER_BEAT - 1] = 0.01;
    decodeChannels.mockResolvedValue([heard, new Float32Array(heard.length)]);
    const { result } = open(song);
    await act(() => result.current.bounceTrack(bass.id));

    const [rendered] = exportStems.mock.calls[0] as [Project];
    expect(rendered.lengthBars).toBe(4);
    expect(context.project.lengthBars).toBe(3);
    expect(context.project.tracks).toMatchObject([
      { id: bass.id, mute: true },
      { name: "Bass audio", clips: [{ name: "Bass", startBeat: 4, durationBeats: 5 }] },
    ]);
  });

  it("leaves volume automation to the new track, and keeps a Splice sample recognizable", async () => {
    const lane = (target: "track.volume" | "insert:filter:highCutHz:f") => ({
      ...{ id: target, target, enabled: true, interpolation: "linear" as const },
      points: [],
    });
    const assetPath = "assets/splice/pad.wav";
    const track = {
      ...song.tracks[0]!,
      automation: [lane("track.volume"), lane("insert:filter:highCutHz:f")],
      samples: [{ name: "Pad", assetPath, pitch: 60 }],
    };
    const { result } = open({ ...song, tracks: [track] });
    await act(() => result.current.bounceTrack(bass.id));

    const [rendered] = exportStems.mock.calls[0] as [Project];
    expect(rendered.tracks[0]!.automation).toMatchObject([{ target: "insert:filter:highCutHz:f" }]);
    expect(context.project.tracks[1]!.automation).toMatchObject([{ target: "track.volume" }]);
    expect(importAudioData.mock.calls[0]![2]).toMatchObject({ madeFrom: assetPath });
  });

  it("adds no track to a song that is full", async () => {
    const others = Array.from({ length: 255 }, () => createEmptyMidiTrack("Other"));
    const { result } = open({ ...song, tracks: [...song.tracks, ...others] });
    await act(() => result.current.bounceTrack(bass.id));
    expect(result.current.status).toBe("Could not bounce Bass. A song can have up to 256 tracks.");
    expect(context.project.tracks).toHaveLength(256);
    expect(deleteStagedAsset).toHaveBeenCalled();
  });

  it("throws the audio away if the track changed while it was rendered", async () => {
    let finish = (_: unknown) => {};
    importAudioData.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    const { result } = open(song);
    let bounce: Promise<void>;
    act(() => {
      bounce = result.current.bounceTrack(bass.id);
    });
    expect(result.current.status).toBe("Bouncing Bass…");
    act(() =>
      context.dispatch({ type: "SET_TRACK_INSTRUMENT", trackId: bass.id, instrumentId: "drum-kit" }),
    );
    await act(async () => {
      await vi.waitFor(() => expect(importAudioData).toHaveBeenCalled());
      finish({ assetPath: "assets/rendered.wav" });
      await bounce;
    });
    expect(context.project.tracks).toHaveLength(1);
    expect(deleteStagedAsset).toHaveBeenCalledWith("assets/rendered.wav", { projectGeneration: 3 });
    expect(result.current.status).toMatch(/changed meanwhile/);
  });
});
