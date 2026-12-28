import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  createEmptyMidiTrack,
  EMPTY_PROJECT,
  type MidiTrack,
  type Project,
} from "@composer/song";

const { decodeMono, hearNotes } = vi.hoisted(() => ({ decodeMono: vi.fn(), hearNotes: vi.fn() }));
vi.mock("@/lib/audio/decode-mono", () => ({ decodeMono }));
vi.mock("@/lib/audio/hear-notes", () => ({ hearNotes }));

import type { EditorFileImportDeps } from "./editor-file-import";
import { bumpProjectGeneration, createImportGuard } from "./import-guard";
import { loadTrackSample } from "./load-track-sample";

const imported = { name: "Vox.wav", assetPath: "assets/vox.wav", url: "" };
const piano: MidiTrack = { ...createEmptyMidiTrack("Keys"), id: "track", instrumentId: "piano" };
const drums: MidiTrack = { ...piano, instrumentId: "drum-kit" };

describe("loadTrackSample", () => {
  const dispatch = vi.fn();
  const cleanupStagedAsset = vi.fn(async () => {});
  const guard = createImportGuard();
  const load = (track: MidiTrack, pitch: number | null, now = guard) => {
    const project: Project = { ...EMPTY_PROJECT, tracks: [track] };
    const deps: EditorFileImportDeps = {
      getGuard: () => now,
      getProject: () => project,
      dispatch,
      cleanupStagedAsset,
      importContext: () => ({ projectGeneration: 0 }),
    };
    return loadTrackSample(imported, { trackId: "track", pitch }, guard, deps);
  };

  beforeEach(() => {
    vi.clearAllMocks();
    decodeMono.mockResolvedValue({ mono: new Float32Array(1000), sampleRate: 16_000 });
    hearNotes.mockResolvedValue([{ startSeconds: 0, endSeconds: 1, pitch: 57 }]);
  });

  it("plays all keys from the note it hears, or from the key it was dropped on", async () => {
    await load(piano, null);
    await load(piano, 64);
    const sample = { name: "Vox", assetPath: "assets/vox.wav" };
    const action = { type: "SET_TRACK_SAMPLES", trackId: "track" };
    expect(dispatch.mock.calls).toEqual([
      [{ ...action, samples: [{ ...sample, pitch: 57 }] }],
      [{ ...action, samples: [{ ...sample, pitch: 64 }] }],
    ]);
  });

  it("goes on one pad of a drum kit, or turns the kit into keys", async () => {
    await load(drums, 38);
    await load(drums, null);
    expect(dispatch.mock.calls[0]![0]).not.toHaveProperty("instrumentId");
    expect(dispatch.mock.calls[0]![0]).toMatchObject({ samples: [{ pitch: 38 }] });
    expect(dispatch.mock.calls[1]![0]).toMatchObject({
      samples: [{ pitch: 57 }],
      instrumentId: "basic-synth",
    });
  });

  it("removes the file again when it can't be used", async () => {
    await expect(load({ ...piano, locked: true }, null)).rejects.toThrow("gone or locked");
    await expect(load(piano, null, bumpProjectGeneration(guard, 2))).rejects.toThrow("cancelled");
    decodeMono.mockRejectedValue(new Error("bad header"));
    await expect(load(piano, null)).rejects.toThrow('could not read "Vox.wav"');
    expect(cleanupStagedAsset).toHaveBeenCalledTimes(3);
    expect(dispatch).not.toHaveBeenCalled();
  });
});
