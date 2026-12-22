import { Midi } from "@tonejs/midi";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEMO_PROJECT } from "@/lib/project/demo";
import { beginImportBatch, createImportGuard } from "./import-guard";
import {
  applyImportedAudio,
  applyImportedMidi,
  type EditorFileImportDeps,
} from "./editor-file-import";

vi.mock("./drop-import-audio", () => ({
  loadAudioDurationBeats: vi.fn(async () => 8),
}));

const matchLoopTempo = vi.hoisted(() => vi.fn());
vi.mock("./match-loop-tempo", () => ({ matchLoopTempo }));

function createValidMidiBytes(): Uint8Array {
  const midi = new Midi();
  midi.header.setTempo(DEMO_PROJECT.tempo);
  const track = midi.addTrack();
  track.addNote({ midi: 60, time: 0, duration: 0.5 });
  return new Uint8Array(midi.toArray());
}

function createDeps(overrides: Partial<EditorFileImportDeps> = {}): {
  deps: EditorFileImportDeps;
  dispatch: ReturnType<typeof vi.fn>;
  cleanupStagedAsset: ReturnType<typeof vi.fn>;
} {
  let guard = createImportGuard();
  const dispatch = vi.fn();
  const cleanupStagedAsset = vi.fn(async () => undefined);

  const deps: EditorFileImportDeps = {
    guard: {
      get: () => guard,
      set: (next) => {
        guard = next;
      },
    },
    dispatch,
    cleanupStagedAsset,
    importContext: () => ({ projectGeneration: guard.projectGeneration }),
    ...overrides,
  };

  return { deps, dispatch, cleanupStagedAsset };
}

describe("applyImportedMidi", () => {
  beforeEach(() => {
    vi.stubGlobal("crypto", {
      randomUUID: () => "test-uuid",
    });
  });

  it("dispatches patches and returns placement for valid MIDI", async () => {
    const { deps, dispatch } = createDeps();
    const batch = beginImportBatch(deps.guard.get());
    deps.guard.set(batch.guard);

    const placement = await applyImportedMidi(
      DEMO_PROJECT,
      { name: "lead.mid", data: createValidMidiBytes() },
      { preferTrackId: "trk-drums" },
      batch.token,
      deps,
    );

    expect(placement.startBeat).toBeGreaterThanOrEqual(0);
    expect(placement.durationBeats).toBeGreaterThan(0);
    expect(placement.trackId).toBe("trk-drums");
    expect(dispatch).toHaveBeenCalledWith(
      expect.objectContaining({ type: "COMMIT_PATCHES" }),
    );
    expect(dispatch).toHaveBeenCalledWith(
      expect.objectContaining({ type: "SET_SELECTION" }),
    );
  });

  it("throws when the import guard is stale", async () => {
    const { deps } = createDeps();
    const batch = beginImportBatch(deps.guard.get());
    deps.guard.set(batch.guard);

    deps.guard.set({
      projectGeneration: batch.token.projectGeneration + 1,
      importGeneration: batch.token.importGeneration,
    });

    await expect(
      applyImportedMidi(
        DEMO_PROJECT,
        { name: "lead.mid", data: createValidMidiBytes() },
        {},
        batch.token,
        deps,
      ),
    ).rejects.toThrow(/cancelled because the project changed/i);
  });
});

describe("applyImportedAudio", () => {
  beforeEach(() => {
    matchLoopTempo.mockReset().mockResolvedValue(null);
    vi.stubGlobal("crypto", {
      randomUUID: () => "test-uuid",
    });
  });

  it("dispatches patches and returns placement for staged audio", async () => {
    const { deps, dispatch } = createDeps();
    const batch = beginImportBatch(deps.guard.get());
    deps.guard.set(batch.guard);

    const placement = await applyImportedAudio(
      DEMO_PROJECT,
      {
        name: "stem.wav",
        assetPath: "assets/stem.wav",
        url: "composer-asset://assets/stem.wav",
      },
      { startBeat: 16, forceNewTrack: true },
      batch.token,
      deps,
    );

    expect(placement).toEqual({
      trackId: expect.any(String),
      startBeat: 16,
      durationBeats: 8,
    });
    expect(dispatch).toHaveBeenCalledWith(
      expect.objectContaining({ type: "COMMIT_PATCHES" }),
    );
    expect(dispatch).toHaveBeenCalledWith(
      expect.objectContaining({ type: "SET_SELECTION" }),
    );
  });

  it("places a matched loop in one commit, and still imports audio it cannot read", async () => {
    const importStem = async () => {
      const { deps, dispatch } = createDeps();
      const batch = beginImportBatch(deps.guard.get());
      deps.guard.set(batch.guard);
      const placement = await applyImportedAudio(
        DEMO_PROJECT,
        {
          name: "stem.wav",
          assetPath: "assets/stem.wav",
          url: "composer-asset://assets/stem.wav",
        },
        { startBeat: 0, forceNewTrack: true },
        batch.token,
        deps,
      );
      const commits = dispatch.mock.calls
        .map(([action]) => action)
        .filter((action) => action.type === "COMMIT_PATCHES");
      return { placement, commits };
    };

    const alignment = { mode: "stretch" };
    matchLoopTempo.mockResolvedValueOnce({ durationBeats: 16, alignment });
    const matched = await importStem();
    expect(matched.placement.durationBeats).toBe(16);
    expect(matched.commits).toHaveLength(1);
    expect(matched.commits[0].patches.at(-1).clip).toMatchObject({ alignment });

    matchLoopTempo.mockRejectedValueOnce(new Error("Cannot decode"));
    expect((await importStem()).placement.durationBeats).toBe(8);
  });

  it("cleans up staged assets and throws when the import guard is stale", async () => {
    const dispatch = vi.fn();
    const cleanupStagedAsset = vi.fn(async () => undefined);
    const batch = beginImportBatch(createImportGuard());
    let guard = batch.guard;
    let guardReads = 0;

    const deps: EditorFileImportDeps = {
      guard: {
        get: () => {
          guardReads += 1;
          if (guardReads === 1) return guard;
          return {
            projectGeneration: batch.token.projectGeneration,
            importGeneration: batch.token.importGeneration + 1,
          };
        },
        set: (next) => {
          guard = next;
        },
      },
      dispatch,
      cleanupStagedAsset,
      importContext: () => ({ projectGeneration: guard.projectGeneration }),
    };

    await expect(
      applyImportedAudio(
        DEMO_PROJECT,
        {
          name: "stem.wav",
          assetPath: "assets/stem.wav",
          url: "composer-asset://assets/stem.wav",
        },
        {},
        batch.token,
        deps,
      ),
    ).rejects.toThrow(/cancelled because the project changed/i);

    expect(cleanupStagedAsset).toHaveBeenCalledWith(
      "assets/stem.wav",
      batch.token,
    );
  });
});
