import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resolveUploadRangeMs, stageReferenceUpload } from "./stage-reference-upload";

vi.mock("@/lib/audio/asset-byte-cache", () => ({
  assetByteCache: {
    getNamespace: () => "project",
    fetchBytes: async () => new ArrayBuffer(4),
  },
}));

const importAudioData = vi.fn();

describe("stageReferenceUpload", () => {
  beforeEach(() => {
    vi.stubGlobal(
      "OfflineAudioContext",
      class {
        async decodeAudioData() {
          // Silent for 10 seconds, then loud, so a wrong cut is visible.
          const samples = new Float32Array(20 * 48_000).fill(0.5, 10 * 48_000);
          return { numberOfChannels: 2, getChannelData: () => samples };
        }
      },
    );
    importAudioData
      .mockReset()
      .mockResolvedValue({ assetPath: "assets/upload.wav" });
    vi.stubGlobal("window", { composer: { files: { importAudioData } } });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("stages only the selected audio", async () => {
    const staged = await stageReferenceUpload({
      assetPath: "assets/song.mp3",
      referenceRangeMs: { startMs: 10_000, endMs: 14_000 },
      projectGeneration: 2,
    });

    expect(staged).toEqual({
      assetPath: "assets/upload.wav",
      referenceRangeMs: { startMs: 0, endMs: 4_000 },
    });
    const [name, wav, context] = importAudioData.mock.calls[0]!;
    expect(name).toMatch(/\.wav$/);
    expect(context).toEqual({ projectGeneration: 2 });
    expect(wav.byteLength).toBe(44 + 4 * 48_000 * 2 * 2);
    const view = new DataView(wav.buffer, wav.byteOffset);
    expect(view.getInt16(44, true)).toBeGreaterThan(16_000);
  });
});

describe("resolveUploadRangeMs", () => {
  it("widens short selections to three seconds inside the source", () => {
    expect(resolveUploadRangeMs({ startMs: 5_000, endMs: 6_000 }, 20_000)).toEqual(
      { startMs: 5_000, endMs: 8_000 },
    );
    expect(
      resolveUploadRangeMs({ startMs: 19_000, endMs: 20_000 }, 20_000),
    ).toEqual({ startMs: 17_000, endMs: 20_000 });
    expect(resolveUploadRangeMs({ startMs: 0, endMs: 1_000 }, 2_000)).toEqual({
      startMs: 0,
      endMs: 2_000,
    });
  });
});
