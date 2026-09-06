// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import {
  AudioRecorder,
  AudioRecorderDeviceMissingError,
  AudioRecorderPermissionDeniedError,
} from "./audio-recorder";

describe("AudioRecorder", () => {
  it("start/stop encodes WAV with a RIFF header", async () => {
    const recorder = new AudioRecorder({
      getUserMedia: vi.fn().mockResolvedValue({ getTracks: () => [] }),
      createCaptureSession: () => ({
        pushChunk(chunk) {
          void chunk;
        },
        getSampleRate: () => 44100,
        getChunks: () => [new Float32Array([0, 0.5, -0.5, 0.25])],
        dispose: vi.fn(),
      }),
    });

    await recorder.start();
    const wav = recorder.stop();

    expect(String.fromCharCode(...wav.slice(0, 4))).toBe("RIFF");
    expect(String.fromCharCode(...wav.slice(8, 12))).toBe("WAVE");
  });

  it("maps permission denial to a typed error", async () => {
    const recorder = new AudioRecorder({
      getUserMedia: vi.fn().mockRejectedValue(new DOMException("denied", "NotAllowedError")),
    });

    await expect(recorder.start()).rejects.toBeInstanceOf(
      AudioRecorderPermissionDeniedError,
    );
  });

  it("maps missing devices to a typed error", async () => {
    const recorder = new AudioRecorder({
      getUserMedia: vi.fn().mockRejectedValue(new DOMException("missing", "NotFoundError")),
    });

    await expect(recorder.start()).rejects.toBeInstanceOf(
      AudioRecorderDeviceMissingError,
    );
  });

  it("stops the media stream if capture session setup fails", async () => {
    const stop = vi.fn();
    const recorder = new AudioRecorder({
      getUserMedia: vi.fn().mockResolvedValue({ getTracks: () => [{ stop }] }),
      createCaptureSession: () => {
        throw new Error("context failed");
      },
    });

    await expect(recorder.start()).rejects.toThrow("context failed");
    expect(stop).toHaveBeenCalledOnce();
  });
});
