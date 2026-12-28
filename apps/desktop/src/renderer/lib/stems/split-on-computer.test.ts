import { beforeEach, describe, expect, it, vi } from "vitest";
import { STEM_MODEL_FILES } from "@composer/desktop/shared/stem-model";
import { cancelTrackedMusicRequests } from "@/lib/music/music-request-tracker";
import { splitOnComputer } from "./split-on-computer";
import type { SplitStemsInput, SplitStemsOutput } from "./split-stems.worker";

const { decodeChannels } = vi.hoisted(() => ({ decodeChannels: vi.fn() }));

vi.mock("@/lib/music/decode-asset-channels", () => ({ decodeChannels }));
vi.mock("@/lib/audio/asset-byte-cache", () => ({
  assetByteCache: { getNamespace: () => "test", fetchBytes: async () => new ArrayBuffer(8) },
}));

const REQUEST = { assetPath: "assets/song.mp3", projectGeneration: 3 };

let sent: SplitStemsInput | undefined;
const terminate = vi.fn();
let outputs: SplitStemsOutput[];

class StandInWorker {
  onmessage: ((event: { data: SplitStemsOutput }) => void) | null = null;
  terminate = terminate;
  postMessage(input: SplitStemsInput) {
    sent = input;
    queueMicrotask(() => outputs.forEach((data) => this.onmessage?.({ data })));
  }
}

describe("splitOnComputer", () => {
  const stemModelFile = vi.fn();
  const downloadStemModel = vi.fn();
  const cancel = vi.fn(async (_requestId: string) => undefined);
  const importAudioData = vi.fn();
  const deleteStagedAsset = vi.fn(async () => undefined);

  beforeEach(() => {
    vi.clearAllMocks();
    sent = undefined;
    outputs = [
      { kind: "progress", fraction: 0.5 },
      {
        kind: "done",
        stems: ["Vocals", "Instrumental"].map((label) => ({ label, wav: new Uint8Array(4) })),
      },
    ];
    vi.stubGlobal("Worker", StandInWorker);
    decodeChannels.mockResolvedValue([new Float32Array(8)]);
    stemModelFile.mockImplementation(async () => new Uint8Array(1));
    downloadStemModel.mockResolvedValue(null);
    importAudioData.mockImplementation(async (name: string) => ({
      name,
      assetPath: `assets/${name}`,
      url: `composer-asset://${name}`,
    }));
    vi.stubGlobal("window", {
      setInterval,
      clearInterval,
      composer: {
        music: {
          stemModelFile,
          downloadStemModel,
          onStemModelProgress: () => () => undefined,
          cancel,
        },
        files: { importAudioData, deleteStagedAsset },
      },
    });
  });

  it("loads the model, splits a mono clip as stereo and imports the stems", async () => {
    const { stems } = await splitOnComputer({ ...REQUEST, vocalsOnly: true });
    expect(stems.map(({ stemLabel, assetPath }) => [stemLabel, assetPath])).toEqual([
      ["Vocals", "assets/vocals.wav"],
      ["Instrumental", "assets/instrumental.wav"],
    ]);
    expect(importAudioData).toHaveBeenCalledWith("vocals.wav", expect.anything(), {
      projectGeneration: REQUEST.projectGeneration,
      madeFrom: REQUEST.assetPath,
    });
    expect(sent!.modelFiles).toHaveLength(STEM_MODEL_FILES.length);
    expect(sent!.mix[1]).toBe(sent!.mix[0]);
    expect(sent!.vocalsOnly).toBe(true);
    expect(terminate).toHaveBeenCalledOnce();
  });

  it("stops between two model files", async () => {
    stemModelFile.mockImplementation(async () => {
      cancelTrackedMusicRequests();
      return new Uint8Array(1);
    });
    await expect(splitOnComputer(REQUEST)).rejects.toThrow("cancelled");
    expect(stemModelFile).toHaveBeenCalledOnce();
    expect(sent).toBeUndefined();
  });

  it("stops the download that it waits for", async () => {
    let fail: (error: Error) => void = () => undefined;
    downloadStemModel.mockImplementation(
      () => new Promise((_resolve, reject) => (fail = reject)),
    );
    cancel.mockImplementation(async (requestId) => {
      if (requestId === downloadStemModel.mock.calls[0]![0]) fail(new Error("Aborted"));
    });
    const splitting = splitOnComputer(REQUEST);
    await vi.waitFor(() => expect(downloadStemModel).toHaveBeenCalledOnce());
    cancelTrackedMusicRequests();
    await expect(splitting).rejects.toThrow("cancelled");
    expect(cancel).toHaveBeenCalledWith(downloadStemModel.mock.calls[0]![0]);
    expect(stemModelFile).not.toHaveBeenCalled();
  });

  it("stops while the model is busy", async () => {
    outputs = [];
    const splitting = splitOnComputer(REQUEST);
    await vi.waitFor(() => expect(sent).toBeDefined());
    cancelTrackedMusicRequests();
    await expect(splitting).rejects.toThrow("cancelled");
    expect(terminate).toHaveBeenCalledOnce();
    expect(importAudioData).not.toHaveBeenCalled();
  });

  it("deletes the stems it imported when it is stopped before the last one", async () => {
    importAudioData.mockImplementationOnce(async (name: string) => {
      cancelTrackedMusicRequests();
      return { name, assetPath: `assets/${name}`, url: "composer-asset://a" };
    });
    await expect(splitOnComputer(REQUEST)).rejects.toThrow("cancelled");
    expect(deleteStagedAsset).toHaveBeenCalledExactlyOnceWith("assets/vocals.wav", {
      projectGeneration: 3,
    });
  });

  it("points at ElevenLabs for a file whose stems are too large", async () => {
    decodeChannels.mockResolvedValue([{ length: 44_100 * 400 }]);
    await expect(splitOnComputer(REQUEST)).rejects.toThrow(/up to 6 minutes.*ElevenLabs/);
    expect(stemModelFile).not.toHaveBeenCalled();
  });
});
