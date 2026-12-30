import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MusicGenerationError } from "@composer/ai-music/errors";
import { spliceEditedRangeToWav } from "./splice-edited-range-to-wav";
import { importSplicedInpaint } from "./import-spliced-inpaint";

const { fetchBytes } = vi.hoisted(() => ({ fetchBytes: vi.fn() }));

vi.mock("@/lib/audio/asset-byte-cache", () => ({
  assetByteCache: { getNamespace: () => "project", fetchBytes },
}));

const SAMPLE_RATE = 48_000;
/** Stands for the bytes of the source file. */
const SOURCE_VALUE = 0.25;
/** What the source file sounds like, if not the same value all through. */
const decoded: { source?: Float32Array } = {};
const generationSuccess = {
  clientRequestId: "00000000-0000-4000-8000-000000000001",
  generationMode: "inpaint" as const,
  provider: "lyria" as const,
  modelId: "lyria-4" as const,
  providerRequestId: "lyria-interaction",
  providerSongId: "lyria-interaction",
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
    decoded.source = undefined;
    fetchBytes.mockResolvedValue(Float32Array.of(SOURCE_VALUE).buffer);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(Float32Array.of(0.5).buffer)),
    );
    vi.stubGlobal(
      "Worker",
      class {
        onmessage?: (event: { data: Uint8Array }) => void;
        postMessage(request: Parameters<typeof spliceEditedRangeToWav>[0]) {
          this.onmessage?.({ data: spliceEditedRangeToWav(request) });
        }
        terminate() {}
      },
    );
    vi.stubGlobal(
      "OfflineAudioContext",
      class {
        async decodeAudioData(bytes: ArrayBuffer) {
          const [value] = new Float32Array(bytes);
          const samples =
            (value === SOURCE_VALUE && decoded.source) ||
            new Float32Array(5 * SAMPLE_RATE).fill(value!);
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

  it("puts new bars into just the part of the source that came back", async () => {
    const source = Float32Array.from({ length: 5 * SAMPLE_RATE }, (_, index) => index / 1e6);
    decoded.source = source;

    await importSplicedInpaint({
      ...input,
      returnedWindowMs: { startMs: 500, endMs: 4_500 },
      replaceRangeMs: { startMs: 1_000, endMs: 4_000 },
    });

    const wav: Uint8Array = importAudioData.mock.calls[0]![1];
    const samples = new Int16Array(wav.slice(44).buffer);
    const original = (index: number) => source[index + 0.5 * SAMPLE_RATE]! * 32_767;
    // One more millisecond than the window.
    expect(samples).toHaveLength(4 * SAMPLE_RATE + SAMPLE_RATE / 1000);
    const isOriginal = (index: number) => Math.abs(samples[index]! - original(index)) <= 1;
    expect(isOriginal(0)).toBe(true);
    expect(isOriginal(0.48 * SAMPLE_RATE)).toBe(true);
    expect(samples[0.5 * SAMPLE_RATE]).toBeCloseTo(0.5 * 32_767, -1);
    expect(samples[3.4 * SAMPLE_RATE]).toBeCloseTo(0.5 * 32_767, -1);
    expect(isOriginal(3.5 * SAMPLE_RATE)).toBe(true);
    expect(isOriginal(samples.length - 1)).toBe(true);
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

  it("does not decode an error page as audio", async () => {
    vi.mocked(fetch).mockResolvedValue(new Response("Gone", { status: 404 }));
    await expect(importSplicedInpaint(input)).rejects.toThrow(
      "Could not read the edited audio.",
    );
    expect(importAudioData).not.toHaveBeenCalled();
  });
});
