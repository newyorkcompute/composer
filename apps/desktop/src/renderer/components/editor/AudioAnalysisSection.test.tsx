// @vitest-environment jsdom
import "../../../test/setup-react";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AudioAnalysisSection } from "./AudioAnalysisSection";
import type { AudioClip } from "@composer/song";
import { DEFAULT_AUDIO_CLIP_FIELDS } from "@composer/song/types";

const mocks = vi.hoisted(() => ({
  mockRetry: vi.fn(() => ({ state: "decoding" as const })),
  mockRequest: vi.fn(() => ({ status: { state: "decoding" as const }, requestKey: null })),
  mockGetStatus: vi.fn((): import("@/lib/audio/audio-analysis-cache").AudioAnalysisCacheStatus => ({
    state: "idle",
  })),
}));

vi.mock("@/lib/audio/audio-analysis-cache", async () => {
  const actual = await vi.importActual<typeof import("@/lib/audio/audio-analysis-cache")>(
    "@/lib/audio/audio-analysis-cache",
  );
  return {
    ...actual,
    audioAnalysisCache: {
      getNamespace: () => "test-ns",
      getStatus: mocks.mockGetStatus,
      subscribe: () => () => undefined,
      request: mocks.mockRequest,
      cancel: vi.fn(),
      retry: mocks.mockRetry,
    },
  };
});

const clip: AudioClip = {
  id: "clip-1",
  trackId: "track-1",
  name: "Test",
  assetPath: "assets/test.wav",
  startBeat: 0,
  durationBeats: 8,
  locked: false,
  ...DEFAULT_AUDIO_CLIP_FIELDS,
};

describe("AudioAnalysisSection", () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it("renders analyze action and idle hint", () => {
    render(
      <AudioAnalysisSection
        clip={clip}
        tempoBpm={120}
        beatsPerBar={4}
        namespace="test-ns"
      />,
    );
    expect(screen.getByRole("button", { name: /analyze audio/i })).toBeInTheDocument();
    expect(screen.getByText(/run analysis/i)).toBeInTheDocument();
  });

  it.each([
    ["inside the clip", { startBar: 1, endBar: 2 }, { startBar: 1, endBar: 2 }],
    ["partly outside it", { startBar: 0, endBar: 2 }, null],
    ["after it", { startBar: 8, endBar: 9 }, null],
  ])("analyzes bars selected %s, or else the whole clip", async (_, barRange, analyzed) => {
    render(
      <AudioAnalysisSection
        clip={{ ...clip, startBeat: 4, durationBeats: 8 }}
        tempoBpm={120}
        beatsPerBar={4}
        barRange={barRange}
        namespace="test-ns"
      />,
    );
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /analyze audio/i }));
    expect(mocks.mockRequest).toHaveBeenCalledWith(
      expect.objectContaining({ timeline: expect.objectContaining({ barRange: analyzed }) }),
    );
  });

  it("calls cache.retry on Retry after error", async () => {
    mocks.mockGetStatus.mockReturnValue({ state: "error", error: "failed", canRetry: true });
    const user = userEvent.setup();
    render(
      <AudioAnalysisSection
        clip={clip}
        tempoBpm={120}
        beatsPerBar={4}
        namespace="test-ns"
      />,
    );
    await user.click(screen.getByRole("button", { name: /retry analysis/i }));
    expect(mocks.mockRetry).toHaveBeenCalled();
  });
});
