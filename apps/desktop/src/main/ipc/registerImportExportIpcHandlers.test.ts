import { beforeEach, describe, expect, it, vi } from "vitest";

import { IPC_CHANNELS } from "../../shared/ipc";

const handlers = new Map<string, (...args: unknown[]) => unknown>();

vi.mock("electron", () => ({
  ipcMain: {
    handle: (channel: string, handler: (...args: unknown[]) => unknown) => {
      handlers.set(channel, handler);
    },
  },
}));

const mainWindow = { id: "main" };
const trustedWindow = vi.fn();
const importMidi = vi.fn();
const importMusicXml = vi.fn();
const importAudio = vi.fn();
const importAudioFromBytes = vi.fn();
const deleteStagedAsset = vi.fn();
const exportMidi = vi.fn();
const exportMusicXml = vi.fn();
const exportWav = vi.fn();
const exportWavStems = vi.fn();

const CONTEXT = { projectGeneration: 4 };
const AUDIO = new Uint8Array([1, 2, 3, 4]);

async function invoke(channel: string, ...args: unknown[]): Promise<unknown> {
  const handler = handlers.get(channel);
  expect(handler, channel).toBeTypeOf("function");
  return handler?.({}, ...args);
}

describe("registerImportExportIpcHandlers", () => {
  beforeEach(async () => {
    handlers.clear();
    vi.clearAllMocks();
    trustedWindow.mockReturnValue(mainWindow);

    const { registerImportExportIpcHandlers } = await import(
      "./registerImportExportIpcHandlers"
    );
    registerImportExportIpcHandlers(trustedWindow, {
      importMidi,
      importMusicXml,
      importAudio,
      importAudioFromBytes,
      deleteStagedAsset,
      exportMidi,
      exportMusicXml,
      exportWav,
      exportWavStems,
    } as never);
  });

  it("imports MIDI and audio through the trusted window", async () => {
    const midi = { name: "part.mid", data: new Uint8Array([0x4d]) };
    const audio = {
      name: "loop.wav",
      assetPath: "assets/loop.wav",
      url: "composer-asset://loop.wav",
    };
    importMidi.mockResolvedValue(midi);
    importAudio.mockResolvedValue(audio);

    await expect(invoke(IPC_CHANNELS.importMidi)).resolves.toEqual(midi);
    await expect(invoke(IPC_CHANNELS.importAudio)).resolves.toEqual(audio);

    const musicxml = {
      name: "part.musicxml",
      data: new Uint8Array([0x3c, 0x3f]),
    };
    importMusicXml.mockResolvedValue(musicxml);

    await expect(invoke(IPC_CHANNELS.importMusicXml)).resolves.toEqual(musicxml);

    expect(importMidi).toHaveBeenCalledWith(mainWindow);
    expect(importMusicXml).toHaveBeenCalledWith(mainWindow);
    expect(importAudio).toHaveBeenCalledWith(mainWindow);
  });

  it("imports audio bytes from a Uint8Array or ArrayBuffer", async () => {
    const imported = {
      name: "take.wav",
      assetPath: "assets/take.wav",
      url: "composer-asset://take.wav",
    };
    importAudioFromBytes.mockResolvedValue(imported);
    const name = `${"a".repeat(236)}.wav`;

    await expect(
      invoke(IPC_CHANNELS.importAudioData, name, AUDIO, CONTEXT),
    ).resolves.toEqual(imported);
    expect(importAudioFromBytes).toHaveBeenCalledWith(name, AUDIO, 4);

    const buffer = new ArrayBuffer(2);
    new Uint8Array(buffer).set([9, 8]);
    await invoke(IPC_CHANNELS.importAudioData, "buffer.wav", buffer, CONTEXT);
    expect(importAudioFromBytes).toHaveBeenLastCalledWith(
      "buffer.wav",
      new Uint8Array([9, 8]),
      4,
    );
  });

  it("rejects malformed audio-byte imports before writing", async () => {
    await expect(
      invoke(IPC_CHANNELS.importAudioData, "", AUDIO, CONTEXT),
    ).rejects.toThrow(/invalid audio import request/i);
    await expect(
      invoke(IPC_CHANNELS.importAudioData, "a".repeat(241), AUDIO, CONTEXT),
    ).rejects.toThrow(/invalid audio import request/i);
    await expect(
      invoke(IPC_CHANNELS.importAudioData, "take.wav", [1, 2, 3], CONTEXT),
    ).rejects.toThrow(/invalid audio import request/i);
    await expect(
      invoke(IPC_CHANNELS.importAudioData, "take.wav", new Uint8Array(), CONTEXT),
    ).rejects.toThrow(/invalid audio import request/i);
    await expect(
      invoke(IPC_CHANNELS.importAudioData, "take.wav", AUDIO, {}),
    ).rejects.toThrow(/invalid import context/i);

    expect(importAudioFromBytes).not.toHaveBeenCalled();
  });

  it("deletes a staged asset for a valid path and generation", async () => {
    deleteStagedAsset.mockResolvedValue(undefined);

    await expect(
      invoke(IPC_CHANNELS.deleteStagedAsset, "assets/take.wav", CONTEXT),
    ).resolves.toBeUndefined();
    expect(deleteStagedAsset).toHaveBeenCalledWith("assets/take.wav", 4);
  });

  it("rejects staged-asset cleanup with an empty path or bad context", async () => {
    await expect(
      invoke(IPC_CHANNELS.deleteStagedAsset, "", CONTEXT),
    ).rejects.toThrow(/invalid staged asset cleanup request/i);
    await expect(
      invoke(IPC_CHANNELS.deleteStagedAsset, "assets/take.wav", null),
    ).rejects.toThrow(/invalid import context/i);
    expect(deleteStagedAsset).not.toHaveBeenCalled();
  });

  it("exports MIDI only for a bounded name and real bytes", async () => {
    exportMidi.mockResolvedValue("/tmp/part.mid");
    const name = "a".repeat(240);

    await expect(
      invoke(IPC_CHANNELS.exportMidi, name, AUDIO),
    ).resolves.toBe("/tmp/part.mid");
    expect(exportMidi).toHaveBeenCalledWith(mainWindow, name, AUDIO);

    exportMidi.mockClear();
    await expect(
      invoke(IPC_CHANNELS.exportMidi, "part.mid", AUDIO.buffer),
    ).rejects.toThrow(/invalid midi export request/i);
    await expect(
      invoke(IPC_CHANNELS.exportMidi, "", AUDIO),
    ).rejects.toThrow(/invalid midi export request/i);
    await expect(
      invoke(IPC_CHANNELS.exportMidi, "a".repeat(241), AUDIO),
    ).rejects.toThrow(/invalid midi export request/i);
    expect(exportMidi).not.toHaveBeenCalled();
  });

  it("exports MusicXML only for a bounded name and real bytes", async () => {
    exportMusicXml.mockResolvedValue(true);
    const name = "a".repeat(240);

    await expect(
      invoke(IPC_CHANNELS.exportMusicXml, name, AUDIO),
    ).resolves.toBe(true);
    expect(exportMusicXml).toHaveBeenCalledWith(mainWindow, name, AUDIO);

    exportMusicXml.mockClear();
    await expect(
      invoke(IPC_CHANNELS.exportMusicXml, "part.musicxml", AUDIO.buffer),
    ).rejects.toThrow(/invalid musicxml export request/i);
    await expect(
      invoke(IPC_CHANNELS.exportMusicXml, "", AUDIO),
    ).rejects.toThrow(/invalid musicxml export request/i);
    await expect(
      invoke(IPC_CHANNELS.exportMusicXml, "a".repeat(241), AUDIO),
    ).rejects.toThrow(/invalid musicxml export request/i);
    expect(exportMusicXml).not.toHaveBeenCalled();
  });

  it("exports a WAV and rejects an empty buffer", async () => {
    exportWav.mockResolvedValue("/tmp/mix.wav");

    await expect(
      invoke(IPC_CHANNELS.exportWav, "mix.wav", AUDIO),
    ).resolves.toBe("/tmp/mix.wav");
    expect(exportWav).toHaveBeenCalledWith(mainWindow, "mix.wav", AUDIO);

    await expect(
      invoke(IPC_CHANNELS.exportWav, "mix.wav", new Uint8Array()),
    ).rejects.toThrow(/wav export is empty or invalid/i);
    await expect(
      invoke(IPC_CHANNELS.exportWav, "mix.wav", [1, 2]),
    ).rejects.toThrow(/invalid wav export request/i);
  });

  it("exports stem WAVs and rejects a malformed batch", async () => {
    const stems = [
      { fileName: "drums.wav", data: AUDIO },
      { fileName: "bass.wav", data: new Uint8Array([5]) },
    ];
    exportWavStems.mockResolvedValue(["/tmp/drums.wav", "/tmp/bass.wav"]);

    await expect(invoke(IPC_CHANNELS.exportWavStems, stems)).resolves.toEqual([
      "/tmp/drums.wav",
      "/tmp/bass.wav",
    ]);
    expect(exportWavStems).toHaveBeenCalledWith(mainWindow, stems);

    exportWavStems.mockClear();
    await expect(invoke(IPC_CHANNELS.exportWavStems, [])).rejects.toThrow(
      /invalid stem export request/i,
    );
    await expect(
      invoke(IPC_CHANNELS.exportWavStems, [{ fileName: "drums.wav", data: [1] }]),
    ).rejects.toThrow(/invalid stem export request/i);
    await expect(
      invoke(IPC_CHANNELS.exportWavStems, [
        { fileName: "a".repeat(241), data: AUDIO },
      ]),
    ).rejects.toThrow(/invalid stem export request/i);
    await expect(
      invoke(IPC_CHANNELS.exportWavStems, [
        { fileName: "drums.wav", data: new Uint8Array() },
      ]),
    ).rejects.toThrow(/wav export is empty or invalid/i);
    expect(exportWavStems).not.toHaveBeenCalled();
  });

  it("rejects untrusted import and export invocations", async () => {
    trustedWindow.mockImplementation(() => {
      throw new Error("Rejected IPC from an untrusted renderer.");
    });
    const cases: Array<[string, unknown[]]> = [
      [IPC_CHANNELS.importMidi, []],
      [IPC_CHANNELS.importMusicXml, []],
      [IPC_CHANNELS.importAudio, []],
      [IPC_CHANNELS.importAudioData, ["take.wav", AUDIO, CONTEXT]],
      [IPC_CHANNELS.deleteStagedAsset, ["assets/take.wav", CONTEXT]],
      [IPC_CHANNELS.exportMidi, ["part.mid", AUDIO]],
      [IPC_CHANNELS.exportMusicXml, ["part.musicxml", AUDIO]],
      [IPC_CHANNELS.exportWav, ["mix.wav", AUDIO]],
      [IPC_CHANNELS.exportWavStems, [[{ fileName: "drums.wav", data: AUDIO }]]],
    ];

    for (const [channel, args] of cases) {
      await expect(invoke(channel, ...args), channel).rejects.toThrow(
        /untrusted renderer/i,
      );
    }

    expect(importMidi).not.toHaveBeenCalled();
    expect(importMusicXml).not.toHaveBeenCalled();
    expect(importAudio).not.toHaveBeenCalled();
    expect(importAudioFromBytes).not.toHaveBeenCalled();
    expect(deleteStagedAsset).not.toHaveBeenCalled();
    expect(exportMidi).not.toHaveBeenCalled();
    expect(exportMusicXml).not.toHaveBeenCalled();
    expect(exportWav).not.toHaveBeenCalled();
    expect(exportWavStems).not.toHaveBeenCalled();
  });
});
