import { describe, expect, it, vi } from "vitest";
import {
  AudioMetadataError,
  loadAudioDurationBeats,
} from "./drop-import-audio";

function metadataAudio(duration: number): HTMLAudioElement {
  const audio = {
    duration,
    preload: "",
    src: "",
    onloadedmetadata: null as (() => void) | null,
    onerror: null as (() => void) | null,
    load() {
      this.onloadedmetadata?.();
    },
  };
  return audio as unknown as HTMLAudioElement;
}

function audioContext(options: {
  duration?: number;
  error?: Error;
}): AudioContext {
  return {
    decodeAudioData: vi.fn(async () => {
      if (options.error) throw options.error;
      return { duration: options.duration } as AudioBuffer;
    }),
    close: vi.fn(async () => undefined),
  } as unknown as AudioContext;
}

describe("loadAudioDurationBeats", () => {
  it("uses finite HTML audio metadata without fetching the file", async () => {
    const fetchImpl = vi.fn();

    await expect(
      loadAudioDurationBeats("composer-asset://local/assets/clip.wav", 120, {
        createAudio: () => metadataAudio(8),
        fetchImpl,
      }),
    ).resolves.toBe(16);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("decodes bytes when streamed MP3 metadata reports an infinite duration", async () => {
    const context = audioContext({ duration: 7.5 });
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(new Response(Uint8Array.from([0x49, 0x44, 0x33])));

    await expect(
      loadAudioDurationBeats(
        "composer-asset://local/assets/eleven-music.mp3",
        120,
        {
          createAudio: () => metadataAudio(Number.POSITIVE_INFINITY),
          createAudioContext: () => context,
          fetchImpl,
        },
      ),
    ).resolves.toBe(15);
    expect(fetchImpl).toHaveBeenCalledOnce();
    expect(context.decodeAudioData).toHaveBeenCalledOnce();
    expect(context.close).toHaveBeenCalledOnce();
  });

  it("returns a stable metadata error when byte decoding fails", async () => {
    const context = audioContext({ error: new Error("decoder details") });

    await expect(
      loadAudioDurationBeats(
        "composer-asset://local/assets/eleven-music.mp3",
        120,
        {
          createAudio: () => metadataAudio(Number.POSITIVE_INFINITY),
          createAudioContext: () => context,
          fetchImpl: vi
            .fn()
            .mockResolvedValue(new Response(Uint8Array.from([1]))),
        },
      ),
    ).rejects.toEqual(
      new AudioMetadataError("Could not decode audio file metadata."),
    );
    expect(context.close).toHaveBeenCalledOnce();
  });
});
