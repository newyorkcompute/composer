// @vitest-environment jsdom
import "../../../test/setup-react";
import { render, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { drawLoopedWaveform, drawWaveform } from "@/lib/audio/waveform-draw";
import { AudioClipWaveform } from "./AudioClipWaveform";

vi.mock("@/lib/audio/waveform-draw", () => ({
  drawWaveform: vi.fn(),
  drawLoopedWaveform: vi.fn(),
}));

const mockGetStatus = vi.fn();
const mockRequest = vi.fn();
const mockSubscribe = vi.fn();

vi.mock("@/lib/audio/waveform-cache", async () => {
  const actual = await vi.importActual<typeof import("@/lib/audio/waveform-cache")>(
    "@/lib/audio/waveform-cache",
  );
  return {
    ...actual,
    waveformCache: {
      getNamespace: () => "test-ns",
      getStatus: (...args: Parameters<typeof actual.waveformCache.getStatus>) =>
        mockGetStatus(...args),
      request: (...args: Parameters<typeof actual.waveformCache.request>) =>
        mockRequest(...args),
      retry: vi.fn(),
      subscribe: (...args: Parameters<typeof actual.waveformCache.subscribe>) =>
        mockSubscribe(...args),
    },
  };
});

function stubCanvasContext() {
  const fillRect = vi.fn();
  const beginPath = vi.fn();
  const moveTo = vi.fn();
  const lineTo = vi.fn();
  const stroke = vi.fn();
  const clearRect = vi.fn();
  const scale = vi.fn();
  const setTransform = vi.fn();
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
    fillRect,
    beginPath,
    moveTo,
    lineTo,
    stroke,
    clearRect,
    scale,
    setTransform,
  } as unknown as CanvasRenderingContext2D);
  return { fillRect, setTransform };
}

describe("AudioClipWaveform", () => {
  beforeEach(() => {
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({
      top: 0,
      left: 0,
      width: 320,
      height: 48,
      right: 320,
      bottom: 48,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });
    vi.mocked(drawWaveform).mockClear();
    vi.mocked(drawLoopedWaveform).mockClear();
    mockGetStatus.mockReset();
    mockRequest.mockReset();
    mockSubscribe.mockReset();
    mockSubscribe.mockImplementation(() => () => undefined);

    class MockIntersectionObserver {
      private readonly callback: IntersectionObserverCallback;
      constructor(callback: IntersectionObserverCallback) {
        this.callback = callback;
      }
      observe = (target: Element) => {
        this.callback(
          [{ isIntersecting: true, target } as IntersectionObserverEntry],
          this as unknown as IntersectionObserver,
        );
      };
      disconnect = vi.fn();
      unobserve = vi.fn();
    }
    vi.stubGlobal("IntersectionObserver", MockIntersectionObserver);

    class MockResizeObserver {
      private readonly callback: ResizeObserverCallback;
      constructor(callback: ResizeObserverCallback) {
        this.callback = callback;
      }
      observe = (target: Element) => {
        this.callback(
          [
            {
              target,
              contentRect: { width: 320, height: 48 } as DOMRectReadOnly,
            } as ResizeObserverEntry,
          ],
          this as unknown as ResizeObserver,
        );
      };
      disconnect = vi.fn();
      unobserve = vi.fn();
    }
    vi.stubGlobal("ResizeObserver", MockResizeObserver);
  });

  it("requests waveform data when visible and draws when peaks are ready", async () => {
    stubCanvasContext();
    mockGetStatus.mockReturnValue({ state: "idle" });
    mockRequest.mockReturnValue({
      state: "ready",
      entry: {
        namespace: "test-ns",
        assetPath: "assets/kick.wav",
        durationSeconds: 2,
        peaks: {
          sampleRate: 48_000,
          durationSeconds: 2,
          channelCount: 1,
          levels: [
            {
              samplesPerPeak: 256,
              peaks: new Float32Array([0, 1, -0.5, 0.5]),
            },
          ],
        },
      },
    });

    render(
      <AudioClipWaveform
        assetPath="assets/kick.wav"
        durationBeats={8}
        tempoBpm={120}
      />,
    );

    await waitFor(() => {
      expect(mockRequest).toHaveBeenCalled();
    });
    await waitFor(() => {
      expect(drawWaveform).toHaveBeenCalled();
    });
  });

  it("renders a canvas without error chrome while waveform data is still idle", () => {
    stubCanvasContext();
    mockGetStatus.mockReturnValue({ state: "idle" });
    mockRequest.mockReturnValue({ state: "idle" });

    const { container } = render(
      <AudioClipWaveform
        assetPath="assets/snare.wav"
        durationBeats={4}
        tempoBpm={120}
      />,
    );

    expect(container.querySelector("canvas")).toBeInTheDocument();
    expect(container.querySelector(".editor-waveform-error")).not.toBeInTheDocument();
    expect(drawWaveform).not.toHaveBeenCalled();
  });
});