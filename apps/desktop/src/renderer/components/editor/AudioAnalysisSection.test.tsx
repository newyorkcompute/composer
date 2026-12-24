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

  it("shows validation errors from createAudioAnalysisRequestKey", () => {
    render(
      <AudioAnalysisSection
        clip={{ ...clip, startBeat: 4, durationBeats: 8 }}
        tempoBpm={120}
        beatsPerBar={4}
        barRange={{ startBar: 0, endBar: 2 }}
        namespace="test-ns"
      />,
    );
    expect(
      screen.getByText(/selected bar range must lie fully inside one audio clip/i),
    ).toBeInTheDocument();
    expect(mocks.mockRequest).not.toHaveBeenCalled();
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

  it("shows the chords as a chart", () => {
    const unknown = { kind: "unknown", reason: "test" } as const;
    const range = { startSeconds: 0, endSeconds: 4, durationSeconds: 4 };
    const span = { quality: "major", confidence: 0.9 } as const;
    mocks.mockGetStatus.mockReturnValue({
      state: "ready",
      entry: {
        key: {} as never,
        result: {
          algorithmVersion: 5,
          sourceRange: range,
          analyzedCoverage: {
            requestedDurationSeconds: 4,
            analyzedDurationSeconds: 4,
            method: "full",
          },
          channels: 1,
          sampleRate: 48_000,
          analyzedSampleRate: 22_050,
          peakDbfs: unknown,
          rmsDbfs: unknown,
          loudnessDb: unknown,
          silenceRatio: unknown,
          transientCount: unknown,
          transientDensityPerSecond: unknown,
          bpm: unknown,
          key: unknown,
          chords: {
            kind: "estimated",
            method: "test",
            spans: [
              { ...span, root: "C", startSeconds: 0, endSeconds: 1 },
              { ...span, root: "G", startSeconds: 1, endSeconds: 2 },
            ],
          },
          spectralCentroidHz: unknown,
          brightness: unknown,
          waveformLandmarks: [],
          sectionBoundaries: [],
          vocalPresence: unknown,
        },
      },
    });
    render(
      <AudioAnalysisSection clip={clip} tempoBpm={120} beatsPerBar={4} namespace="test-ns" />,
    );
    expect(screen.getByText("From bar 1: C G | –")).toBeInTheDocument();
  });
});
