// @vitest-environment jsdom
import "../../test/setup-react";
import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEMO_PROJECT } from "@/lib/project/demo";
import { useProjectExport } from "./useProjectExport";

const bounceProjectToWav = vi.fn();
const bounceProjectStemsToWav = vi.fn();

vi.mock("@/lib/audio/bounce-engine", async () => {
  const actual = await vi.importActual<typeof import("@/lib/audio/bounce-engine")>(
    "@/lib/audio/bounce-engine",
  );
  return {
    ...actual,
    bounceProjectToWav: (...args: Parameters<typeof actual.bounceProjectToWav>) =>
      bounceProjectToWav(...args),
    bounceProjectStemsToWav: (...args: Parameters<typeof actual.bounceProjectStemsToWav>) =>
      bounceProjectStemsToWav(...args),
  };
});

vi.mock("@/lib/audio/bounce-lock", () => ({
  isBounceActive: () => false,
  setBounceActive: vi.fn(),
}));

vi.mock("@/hooks/usePlayback", () => ({
  usePlayback: () => ({
    isPlaying: false,
    stop: vi.fn(),
  }),
}));

vi.mock("@/hooks/useProjectStore", () => ({
  useProjectContent: () => ({
    store: {
      committed: DEMO_PROJECT,
    },
  }),
}));

describe("useProjectExport", () => {
  beforeEach(() => {
    bounceProjectToWav.mockReset();
    bounceProjectStemsToWav.mockReset();
    vi.spyOn(window, "confirm").mockReturnValue(true);
    window.composer = {
      files: {
        exportWav: vi.fn().mockResolvedValue(true),
        exportWavStems: vi.fn().mockResolvedValue(true),
        exportMidi: vi.fn().mockResolvedValue(true),
      },
    } as unknown as typeof window.composer;
  });

  it("confirms before saving WAV when bounce reports effect warnings", async () => {
    bounceProjectToWav.mockResolvedValue({
      wav: new Uint8Array(48000),
      durationSeconds: 1,
      missingAssets: [],
      sampleRate: 44100,
      effectWarnings: [
        {
          trackId: DEMO_PROJECT.tracks[0]!.id,
          slot: "eq",
          message: "EQ failed to initialize; slot bypassed.",
        },
      ],
    });

    const { result } = renderHook(() => useProjectExport());

    await act(async () => {
      await result.current.exportWav();
    });

    expect(window.confirm).toHaveBeenCalledWith(
      expect.stringContaining("insert effects failed during bounce"),
    );
    expect(window.composer.files.exportWav).toHaveBeenCalled();
  });

  it("skips saving WAV when effect warning confirm is declined", async () => {
    bounceProjectToWav.mockResolvedValue({
      wav: new Uint8Array(48000),
      durationSeconds: 1,
      missingAssets: [],
      sampleRate: 44100,
      effectWarnings: [
        {
          trackId: DEMO_PROJECT.tracks[0]!.id,
          slot: "reverb",
          message: "Reverb impulse failed to generate; slot bypassed.",
        },
      ],
    });
    vi.spyOn(window, "confirm").mockReturnValue(false);

    const { result } = renderHook(() => useProjectExport());

    await act(async () => {
      await result.current.exportWav();
    });

    expect(window.composer.files.exportWav).not.toHaveBeenCalled();
  });

  it("aggregates stem effect warnings before confirm", async () => {
    bounceProjectStemsToWav.mockResolvedValue([
      {
        trackId: DEMO_PROJECT.tracks[0]!.id,
        fileName: "demo-drums.wav",
        wav: new Uint8Array(48000),
        durationSeconds: 1,
        missingAssets: [],
        effectWarnings: [
          {
            trackId: DEMO_PROJECT.tracks[0]!.id,
            slot: "eq",
            message: "EQ failed to initialize; slot bypassed.",
          },
        ],
      },
      {
        trackId: DEMO_PROJECT.tracks[1]!.id,
        fileName: "demo-chords.wav",
        wav: new Uint8Array(48000),
        durationSeconds: 1,
        missingAssets: [],
        effectWarnings: [
          {
            trackId: DEMO_PROJECT.tracks[1]!.id,
            slot: "eq",
            message: "EQ failed to initialize; slot bypassed.",
          },
        ],
      },
    ]);

    const { result } = renderHook(() => useProjectExport());

    await act(async () => {
      await result.current.exportStems();
    });

    expect(window.confirm).toHaveBeenCalledWith(expect.stringContaining("EQ on"));
    expect(window.composer.files.exportWavStems).toHaveBeenCalled();
  });
});
