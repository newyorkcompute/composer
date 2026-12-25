// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { AudioRecorder } from "./audio-recorder";
import { inputLevel } from "./input-level";
import {
  AudioRecorderDeviceMissingError,
  AudioRecorderPermissionDeniedError,
  type CapturedChunk,
} from "./microphone";
import { setRecordingInputId } from "./recording-input";

const RATE = 1000;

function chunk(capturedAtMs: number, samples: number[]): CapturedChunk {
  return { capturedAtMs, channels: [new Float32Array(samples)], sampleRate: RATE };
}

async function record(chunks: CapturedChunk[]): Promise<AudioRecorder> {
  const recorder = new AudioRecorder({
    getUserMedia: vi.fn().mockResolvedValue({ getTracks: () => [] }),
    createCaptureSession: () => ({ chunks, dispose: vi.fn() }),
  });
  await recorder.start();
  return recorder;
}

/** The samples of a 16-bit WAV, as whole percentages of full scale. */
function samplesOf(wav: Uint8Array): number[] {
  const samples = new Int16Array(wav.slice(44).buffer);
  return [...samples].map((sample) => Math.round((sample / 0x7fff) * 100));
}

describe("AudioRecorder", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    setRecordingInputId(null);
  });

  it("returns a WAV that begins at the requested moment", async () => {
    const recorder = await record([
      chunk(100, [0.1, 0.2, 0.3, 0.4]),
      chunk(104, [0.5, 0.6]),
    ]);
    const wav = recorder.stop(102);

    expect(String.fromCharCode(...wav.slice(0, 4))).toBe("RIFF");
    expect(String.fromCharCode(...wav.slice(8, 12))).toBe("WAVE");
    expect(samplesOf(wav)).toEqual([30, 40, 50, 60]);
  });

  it("reports a microphone that is unplugged while recording", async () => {
    const track = new EventTarget();
    const recorder = new AudioRecorder({
      getUserMedia: vi.fn().mockResolvedValue({ getTracks: () => [track] }),
      createCaptureSession: () => ({ chunks: [], dispose: vi.fn() }),
    });
    const onMicrophoneLost = vi.fn();
    await recorder.start(onMicrophoneLost);
    track.dispatchEvent(new Event("ended"));
    expect(onMicrophoneLost).toHaveBeenCalledOnce();
  });

  it("drops whole chunks from before the requested moment", async () => {
    const recorder = await record([
      chunk(100, [0.1, 0.2]),
      chunk(102, [0.3, 0.4]),
      chunk(104, [0.5, 0.6]),
    ]);
    expect(samplesOf(recorder.stop(103))).toEqual([40, 50, 60]);
  });

  it("starts with silence when the microphone was late", async () => {
    const recorder = await record([chunk(102, [0.1, 0.2])]);
    expect(samplesOf(recorder.stop(100))).toEqual([0, 0, 10, 20]);
  });

  it("keeps its timing when a chunk reports the wrong time", async () => {
    const recorder = await record([
      chunk(105, [0.1, 0.2]),
      chunk(102, [0.3, 0.4]),
      chunk(104, [0.5, 0.6]),
    ]);
    expect(samplesOf(recorder.stop(101))).toEqual([20, 30, 40, 50, 60]);
  });

  it("cuts a recording into stretches, with silence where nothing was recorded", async () => {
    const recorder = await record([chunk(102, [0.1, 0.2, 0.3]), chunk(105, [0.4, 0.5])]);
    const wavs = recorder.stopInStretches([
      { startMs: 100, endMs: 104 },
      { startMs: 104, endMs: 108 },
      { startMs: 1000, endMs: 1002 },
    ]);
    expect(wavs.map(samplesOf)).toEqual([
      [0, 0, 10, 20],
      [30, 40, 50, 0],
      [0, 0],
    ]);
  });

  it("does not let a drifting clock move later stretches", async () => {
    // A microphone that runs 1% slow: 100 samples take 101 ms.
    const recorder = await record(
      Array.from({ length: 50 }, (_, index) =>
        chunk(index * 101, Array.from({ length: 100 }, () => (index === 40 ? 0.5 : 0.1))),
      ),
    );
    const [late] = recorder.stopInStretches([{ startMs: 4000, endMs: 4200 }]);
    // Played at 4040 ms. Counted from the start, it would seem to be 40 ms earlier.
    const onset = samplesOf(late!).indexOf(50);
    expect(Math.abs(onset - 40)).toBeLessThanOrEqual(2);
  });

  it("refuses a take with nothing after the requested moment", async () => {
    await expect(record([]).then((recorder) => recorder.stop(100))).rejects.toThrow(
      "too short",
    );
    await expect(
      record([chunk(100, [0.1, 0.2])]).then((recorder) => recorder.stop(200)),
    ).rejects.toThrow("too short");
  });

  it("captures the unprocessed microphone, in stereo", async () => {
    const planes = [
      [0.2, 0.4],
      [0.6, 0],
    ];
    const close = vi.fn();
    vi.stubGlobal(
      "MediaStreamTrackProcessor",
      class {
        readable = new ReadableStream({
          start(controller) {
            controller.enqueue({
              numberOfFrames: 2,
              numberOfChannels: 2,
              sampleRate: RATE,
              timestamp: 100_000,
              copyTo: (target: Float32Array, options: { planeIndex: number }) =>
                target.set(planes[options.planeIndex]!),
              close,
            });
          },
        });
      },
    );
    const track = { stop: vi.fn() };
    const getUserMedia = vi.fn().mockResolvedValue({
      getTracks: () => [track],
      getAudioTracks: () => [track],
    });
    const recorder = new AudioRecorder({ getUserMedia });
    await recorder.start();
    await vi.waitFor(() => expect(close).toHaveBeenCalledOnce());
    const [left, right] = inputLevel.take();
    expect(left.peak).toBeCloseTo(0.4);
    expect(right.peak).toBeCloseTo(0.6);
    expect(inputLevel.take()[0].peak).toBe(0);

    expect(samplesOf(recorder.stop(100))).toEqual([20, 60, 40, 0]);
    expect(track.stop).toHaveBeenCalledOnce();
    expect(getUserMedia).toHaveBeenCalledWith({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: { ideal: 2 } },
    });
  });

  it.each([
    ["one input", [[0.5, 0.2], [0.001, 0]], [50, 20]],
    ["the other input", [[0, 0.001], [0.5, 0.2]], [50, 20]],
    ["the same sound on both", [[0.5, 0.2], [0.5, 0.2]], [50, 20]],
  ])("records mono from %s", async (_name, channels, expected) => {
    const recorder = await record([
      {
        capturedAtMs: 100,
        sampleRate: RATE,
        channels: channels.map((samples) => new Float32Array(samples)),
      },
    ]);
    const wav = recorder.stop(100);
    expect(wav[22]).toBe(1);
    expect(samplesOf(wav)).toEqual(expected);
  });

  it("asks for the chosen microphone, and says so when it is gone", async () => {
    setRecordingInputId("usb-mic");
    const getUserMedia = vi
      .fn()
      .mockRejectedValue(new DOMException("", "OverconstrainedError"));
    await expect(new AudioRecorder({ getUserMedia }).start()).rejects.toThrow(
      "chosen in Settings is not connected",
    );
    expect(getUserMedia).toHaveBeenCalledWith({
      audio: expect.objectContaining({ deviceId: { exact: "usb-mic" } }),
    });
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
