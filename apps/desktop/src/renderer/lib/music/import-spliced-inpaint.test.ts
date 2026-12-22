import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MusicGenerationError } from "@composer/desktop/shared/music-generation-failure";
import { importSplicedInpaint } from "./import-spliced-inpaint";

const { fetchBytes } = vi.hoisted(() => ({ fetchBytes: vi.fn() }));

vi.mock("@/lib/audio/asset-byte-cache", () => ({
  assetByteCache: { getNamespace: () => "project", fetchBytes },
}));

const SAMPLE_RATE = 48_000;
const generationSuccess = {
  clientRequestId: "00000000-0000-4000-8000-000000000001",
  generationMode: "inpaint" as const,
  provider: "lyria" as const,
  modelId: "lyria-4" as const,
};
const input = {
  sourceAssetPath: "assets/source.mp3",
  edited: {
    name: "lyria-inpaint-1.mp3",
    assetPath: "assets/lyria-inpaint-1.mp3",
    url: "composer-asset://lyria-inpaint-1.mp3",
    generationSuccess,
  },
  replaceRangeMs: { startMs: 1_000, endMs: 4_000 },
  projectGeneration: 3,
};
const importAudioData = vi.fn();
const deleteStagedAsset = vi.fn();

describe("importSplicedInpaint", () => {
  beforeEach(() => {
    const levels: Record<string, number> = {
      "assets/source.mp3": 0.25,
      "assets/lyria-inpaint-1.mp3": 0.5,
    };
    fetchBytes.mockImplementation(async (_namespace, assetPath: string) =>
      Float32Array.of(levels[assetPath]!).buffer,
    );
    vi.stubGlobal(
      "OfflineAudioContext",
      class {
        async decodeAudioData(bytes: ArrayBuffer) {
          const samples = new Float32Array(5 * SAMPLE_RATE).fill(
            new Float32Array(bytes)[0]!,
          );
          return { numberOfChannels: 1, getChannelData: () => samples };
        }
      },
    );
    importAudioData.mockReset().mockResolvedValue({
      name: "lyria-inpaint-1.wav",
      assetPath: "assets/lyria-inpaint-1.wav",
      url: "composer-asset://lyria-inpaint-1.wav",
    });
    deleteStagedAsset.mockReset().mockResolvedValue(undefined);
    vi.stubGlobal("window", {
      composer: { files: { importAudioData, deleteStagedAsset } },
    });
  });

  afterEach(() => vi.unstubAllGlobals());

  it("stages the splice as WAV and discards the full-track version", async () => {
    await expect(importSplicedInpaint(input)).resolves.toEqual({
      name: "lyria-inpaint-1.wav",
      assetPath: "assets/lyria-inpaint-1.wav",
      url: "composer-asset://lyria-inpaint-1.wav",
      generationSuccess,
    });
    const [name, wav, context] = importAudioData.mock.calls[0]!;
    expect(name).toBe("lyria-inpaint-1.wav");
    expect(wav).toHaveLength(44 + 5 * SAMPLE_RATE * 2);
    expect(context).toEqual({ projectGeneration: 3 });
    expect(deleteStagedAsset).toHaveBeenCalledExactlyOnceWith(
      "assets/lyria-inpaint-1.mp3",
      { projectGeneration: 3 },
    );
  });

  it("reports a failed splice and still discards the full-track version", async () => {
    importAudioData.mockRejectedValue(new Error("Disk full."));
    await expect(importSplicedInpaint(input)).rejects.toThrow(
      new MusicGenerationError(
        "The edit could not be placed into the clip, so the clip is unchanged. Disk full.",
      ),
    );
    expect(deleteStagedAsset).toHaveBeenCalledOnce();
  });
});
