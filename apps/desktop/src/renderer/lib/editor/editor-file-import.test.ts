import { Midi } from "@tonejs/midi";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEMO_PROJECT } from "@composer/song/demo";
import { EMPTY_PROJECT } from "@composer/song/empty";
import { createProjectFile } from "@composer/song/project-file";
import { applyPatches, createEmptyMidiTrack, type AudioClip, type Project, type StoreAction } from "@composer/song";
import { tempoMatchToggle } from "./match-loop-tempo";
import { bumpProjectGeneration, createImportGuard } from "./import-guard";
import {
  applyImportedAudio,
  applyImportedMidi,
  ImportCancelledError,
  importDroppedFiles,
  type EditorFileImportDeps,
} from "./editor-file-import";

const loadAudioDurationBeats = vi.hoisted(() => vi.fn());
vi.mock("./drop-import-audio", () => ({ loadAudioDurationBeats }));

const readLoop = vi.hoisted(() => vi.fn());
vi.mock("./match-loop-tempo", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./match-loop-tempo")>()),
  readLoop,
}));

/** Four bars at 90 BPM in G minor, read in double time. */
const LOOP = {
  name: "loop.wav",
  durationSeconds: (16 * 60) / 90,
  tempo: { bpm: 180, beats: 32 },
  key: { pitchClass: "G", scale: "minor", confidence: 0.9 },
};

function createValidMidiBytes(): Uint8Array {
  const midi = new Midi();
  midi.header.setTempo(DEMO_PROJECT.tempo);
  const track = midi.addTrack();
  track.addNote({ midi: 60, time: 0, duration: 0.5 });
  return new Uint8Array(midi.toArray());
}

/** A bass track and a two-bar drum track, at a tempo the project does not have. */
function createSongBytes({ drumsOnly = false } = {}): Uint8Array {
  const midi = new Midi();
  midi.header.setTempo(90);
  if (!drumsOnly) {
    const bass = midi.addTrack();
    bass.name = "Bass line";
    bass.addNote({ midi: 40, ticks: 0, durationTicks: 480 });
  }
  const drums = midi.addTrack();
  drums.name = "Beat";
  drums.channel = 9;
  drums.addNote({ midi: 36, ticks: 7 * 480, durationTicks: 480 });
  return new Uint8Array(midi.toArray());
}

const STEM = {
  name: "stem.wav",
  assetPath: "assets/stem.wav",
  url: "composer-asset://assets/stem.wav",
};

function createDeps(project = DEMO_PROJECT) {
  let guard = createImportGuard();
  const dispatch = vi.fn();
  const cleanupStagedAsset = vi.fn(async () => undefined);
  const deps: EditorFileImportDeps = {
    getGuard: () => guard,
    getProject: () => project,
    dispatch,
    cleanupStagedAsset,
    importAudioData: async (name) => ({
      name,
      assetPath: `assets/${name}`,
      url: `composer-asset://assets/${name}`,
    }),
    importContext: () => ({ projectGeneration: guard.projectGeneration }),
  };
  const openAnotherProject = () => {
    guard = bumpProjectGeneration(guard, guard.projectGeneration + 1);
  };
  const committedPatches = () =>
    dispatch.mock.calls
      .map(([action]) => action as StoreAction)
      .flatMap((action) => (action.type === "COMMIT_PATCHES" ? [action.patches] : []));
  return { deps, dispatch, cleanupStagedAsset, openAnotherProject, committedPatches };
}

function wavFile(name: string): File {
  return new File(["RIFF0000WAVEfmt "], name);
}

beforeEach(() => {
  readLoop.mockReset().mockResolvedValue(null);
  loadAudioDurationBeats.mockReset().mockResolvedValue(8);
});

describe("applyImportedMidi", () => {
  it("adds the clip and selects it", () => {
    const { deps, dispatch } = createDeps();

    const { placement, caveat } = applyImportedMidi(
      { name: "lead.mid", data: createValidMidiBytes() },
      { preferTrackId: "trk-drums" },
      deps.getGuard(),
      deps,
    );

    expect(placement.durationBeats).toBeGreaterThan(0);
    expect(placement.trackId).toBe("trk-drums");
    expect(caveat).toBeNull();
    expect(dispatch.mock.calls.map(([action]) => action.type)).toEqual([
      "COMMIT_PATCHES",
      "SET_SELECTION",
    ]);
  });

  it("puts every track on its own new track, in one undo step", () => {
    const { deps, dispatch, committedPatches } = createDeps({ ...DEMO_PROJECT, lengthBars: 1 });

    const { placement } = applyImportedMidi(
      { name: "song.mid", data: createSongBytes() },
      { startBeat: 8, preferTrackId: "trk-chords" },
      deps.getGuard(),
      deps,
    );

    expect(placement).toEqual({ trackId: undefined, startBeat: 8, durationBeats: 8 });
    const [patches] = committedPatches();
    expect(committedPatches()).toHaveLength(1);
    expect(patches).toEqual([
      { type: "extendProject", lengthBars: 4 },
      {
        type: "addMidiTrack",
        track: expect.objectContaining({ name: "Bass line", instrumentId: "sub-bass" }),
      },
      {
        type: "addMidiTrack",
        track: expect.objectContaining({ name: "Beat", instrumentId: "studio-kit" }),
      },
    ]);
    const project = applyPatches(DEMO_PROJECT, patches ?? []);
    expect(() => createProjectFile(project)).not.toThrow();
    expect(dispatch.mock.lastCall?.[0]).toMatchObject({
      type: "SET_SELECTION",
      selection: { trackIds: project.tracks.slice(-2).map((track) => track.id) },
    });
  });

  it("gives an empty project the file's tempo, in the same undo step", () => {
    const importSong = (project: Project) => {
      const { deps, committedPatches } = createDeps(project);
      const data = createSongBytes();
      const { caveat } = applyImportedMidi({ name: "song.mid", data }, {}, deps.getGuard(), deps);
      expect(committedPatches()).toHaveLength(1);
      return { caveat, tempo: applyPatches(project, committedPatches()[0] ?? []).tempo };
    };
    expect(importSong(EMPTY_PROJECT)).toEqual({ tempo: 90, caveat: null });
    expect(importSong(DEMO_PROJECT).tempo).toBe(DEMO_PROJECT.tempo);
  });

  it("adds a drum file to a drum track, and never to another instrument", () => {
    const importDrums = (preferTrackId: string) => {
      const { deps } = createDeps();
      const data = createSongBytes({ drumsOnly: true });
      return applyImportedMidi({ name: "beat.mid", data }, { preferTrackId }, deps.getGuard(), deps)
        .placement.trackId;
    };
    expect(importDrums("trk-drums")).toBe("trk-drums");
    expect(DEMO_PROJECT.tracks.map((track) => track.id)).not.toContain(importDrums("trk-chords"));
  });

  it("refuses a file with more tracks than a project can hold", () => {
    const tracks = Array.from({ length: 255 }, (_, index) => createEmptyMidiTrack(`T${index}`));
    const { deps, dispatch } = createDeps({ ...DEMO_PROJECT, tracks });
    expect(() =>
      applyImportedMidi({ name: "song.mid", data: createSongBytes() }, {}, deps.getGuard(), deps),
    ).toThrow('"song.mid" has 2 tracks, and a project can hold 256 in total.');
    expect(dispatch).not.toHaveBeenCalled();
  });

  it("adds nothing once another project is open", () => {
    const { deps, dispatch, openAnotherProject } = createDeps();
    const token = deps.getGuard();
    openAnotherProject();

    expect(() =>
      applyImportedMidi(
        { name: "lead.mid", data: createValidMidiBytes() },
        {},
        token,
        deps,
      ),
    ).toThrow(ImportCancelledError);
    expect(dispatch).not.toHaveBeenCalled();
  });
});

describe("applyImportedAudio", () => {
  const importStem = (deps: EditorFileImportDeps, startBeat = 0) =>
    applyImportedAudio(STEM, { startBeat, forceNewTrack: true }, deps.getGuard(), deps);

  it("adds the clip where it was dropped and selects it", async () => {
    const { deps, dispatch } = createDeps();

    expect(await importStem(deps, 16)).toEqual({
      clipId: expect.any(String),
      trackId: expect.any(String),
      startBeat: 16,
      durationBeats: 8,
    });
    expect(dispatch.mock.calls.map(([action]) => action.type)).toEqual([
      "COMMIT_PATCHES",
      "SET_SELECTION",
    ]);
  });

  it("places a matched loop in one commit, and still imports audio it cannot match", async () => {
    readLoop.mockResolvedValueOnce(LOOP);
    const { deps, committedPatches } = createDeps();
    expect((await importStem(deps)).durationBeats).toBe(32);
    expect(committedPatches()).toHaveLength(1);
    expect(committedPatches()[0]?.at(-1)).toMatchObject({
      clip: { alignment: { mode: "stretch" } },
    });

    readLoop.mockRejectedValueOnce(new Error("Cannot decode"));
    expect((await importStem(deps)).durationBeats).toBe(8);
  });

  it("lets the first loop set the tempo and key, in the same undo step", async () => {
    readLoop.mockResolvedValue(LOOP);
    const { deps, committedPatches } = createDeps(EMPTY_PROJECT);
    expect((await importStem(deps)).durationBeats).toBe(16);
    expect(committedPatches()).toHaveLength(1);
    const song = applyPatches(EMPTY_PROJECT, committedPatches()[0]!);
    expect(song).toMatchObject({ tempo: 90, key: "G", scale: "naturalMinor" });
    expect(tempoMatchToggle(song.tracks[0]!.clips[0] as AudioClip, song.tempo)).toBeNull();
  });

  it("keeps a tempo or key that was chosen, and follows a song that has clips", async () => {
    readLoop.mockResolvedValue(LOOP);
    const chosen = createDeps({ ...EMPTY_PROJECT, tempo: 100, key: "D" });
    expect((await importStem(chosen.deps)).durationBeats).toBe(16);
    const started = createDeps({ ...DEMO_PROJECT, tempo: 120, key: "C", scale: "major" });
    await importStem(started.deps);
    for (const { committedPatches } of [chosen, started]) {
      const types = committedPatches()[0]!.map(({ type }) => type);
      expect(types).not.toContain("setTempo");
      expect(types).not.toContain("setKey");
    }
  });

  it("makes the project long enough for a whole song, in the same undo step", async () => {
    const { deps, committedPatches } = createDeps({ ...DEMO_PROJECT, lengthBars: 32 });
    loadAudioDurationBeats.mockResolvedValue(401);

    expect((await importStem(deps)).durationBeats).toBe(401);
    expect(committedPatches()).toHaveLength(1);
    expect(committedPatches()[0]?.[0]).toEqual({ type: "extendProject", lengthBars: 101 });
  });

  it("removes the staged file and says what to do when it cannot be read", async () => {
    const { deps, cleanupStagedAsset } = createDeps();
    loadAudioDurationBeats.mockRejectedValue(new Error("Could not decode"));

    await expect(importStem(deps)).rejects.toThrow(/"stem.wav".*Export it as WAV or MP3/);
    expect(cleanupStagedAsset).toHaveBeenCalledWith("assets/stem.wav", deps.getGuard().projectGeneration);
  });

  it("removes the staged file if another project is opened meanwhile", async () => {
    const { deps, dispatch, cleanupStagedAsset, openAnotherProject } = createDeps();
    const token = deps.getGuard();
    loadAudioDurationBeats.mockImplementation(async () => {
      openAnotherProject();
      return 8;
    });

    await expect(applyImportedAudio(STEM, {}, token, deps)).rejects.toThrow(
      ImportCancelledError,
    );
    expect(cleanupStagedAsset).toHaveBeenCalledWith("assets/stem.wav", token.projectGeneration);
    expect(dispatch).not.toHaveBeenCalled();
  });
});

describe("importDroppedFiles", () => {
  const drop = (files: File[], deps: EditorFileImportDeps, onProgress = vi.fn()) =>
    importDroppedFiles(files, { startBeat: 0 }, deps, onProgress);

  it("imports the good files and explains the bad ones", async () => {
    const { deps, committedPatches } = createDeps();

    const message = await drop(
      [new File(["not audio at all"], "fake.wav"), wavFile("a.wav"), new File(["x"], "notes.txt"), wavFile("b.wav")],
      deps,
    );

    expect(committedPatches()).toHaveLength(2);
    expect(message?.kind).toBe("error");
    expect(message?.message).toMatch(/^2 of 4 files imported\. "fake\.wav" is not.* 1 more could not/);
  });

  it("names the formats it can open when nothing fits", async () => {
    const { deps } = createDeps();
    expect(await drop([new File(["x"], "notes.txt")], deps)).toEqual({
      kind: "error",
      message: expect.stringMatching(/^Composer can't open "notes\.txt"\. Use WAV/),
    });
  });

  it("reports progress for each file and returns nothing when all import", async () => {
    const { deps } = createDeps();
    const onProgress = vi.fn();

    expect(await drop([wavFile("a.wav"), wavFile("b.wav")], deps, onProgress)).toBeNull();
    expect(onProgress.mock.calls.flat()).toEqual([
      "Importing 1 of 2: a.wav…",
      "Importing 2 of 2: b.wav…",
    ]);
  });

  it("keeps the good files' caveats next to what failed", async () => {
    const { deps } = createDeps();
    const song = new File([createSongBytes() as Uint8Array<ArrayBuffer>], "song.mid");
    const caveat = `"song.mid" was written at 90 BPM and plays at your project's 128 BPM.`;

    expect(await drop([song], deps)).toEqual({ kind: "info", message: caveat });
    expect(await drop([song, new File(["x"], "notes.txt")], deps)).toEqual({
      kind: "error",
      message: expect.stringMatching(/^1 of 2 files imported\. .* "song\.mid" was written at 90/),
    });
  });

  it("stops quietly when another project is opened", async () => {
    const { deps, openAnotherProject, committedPatches } = createDeps();
    loadAudioDurationBeats.mockImplementation(async () => {
      openAnotherProject();
      return 8;
    });

    expect(await drop([wavFile("a.wav"), wavFile("b.wav")], deps)).toBeNull();
    expect(committedPatches()).toHaveLength(0);
  });
});
