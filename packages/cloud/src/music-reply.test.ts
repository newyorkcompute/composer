import { afterEach, describe, expect, it, vi } from "vitest";

import { MusicCancelledError, MusicGenerationError } from "@composer/ai-music/errors";
import { LyriaUploadNeededError } from "@composer/ai-music/lyria-song";

import { decodeMusicReply, encodeMusicReply, type MusicReply } from "./music-reply";

const metadata: MusicReply["metadata"] = {
  clientRequestId: "6f1f0d3e-7a53-4b8e-9a55-0d8c3f1f7f10",
  generationMode: "prompt",
  provider: "lyria",
  modelId: "lyria-4",
  providerPrompt: "Jazz",
  lyrics: "Ein Kännchen\nKaffee",
};

const bytesOf = (running: Promise<MusicReply>) => new Response(encodeMusicReply(running)).arrayBuffer();
const outcomeOf = async (error: unknown) =>
  decodeMusicReply(await bytesOf(Promise.reject(error))).catch((thrown: unknown) => thrown);

afterEach(() => vi.useRealTimers());

describe("music reply", () => {
  it("carries the words and every audio file", async () => {
    // The first file looks like the empty lines that keep the connection open.
    const audio = [new Uint8Array([10, 10, 10]), new Uint8Array([1, 2])];
    expect(await decodeMusicReply(await bytesOf(Promise.resolve({ metadata, audio })))).toEqual({
      metadata,
      audio,
    });
  });

  it("carries when the sections of a song play, outside the metadata that older apps are strict about", async () => {
    const sections = [{ name: "Verse", startMs: 0, endMs: 9_800 }, { name: "Chorus", startMs: 9_800 }];
    const audio = [new Uint8Array([1])];
    const bytes = await bytesOf(Promise.resolve({ metadata, audio, sections }));
    const head = JSON.parse(new TextDecoder().decode(bytes).trim().split("\n")[0]!);
    expect(head.metadata).toEqual(metadata);
    expect(await decodeMusicReply(bytes)).toEqual({ metadata, audio, sections });
  });

  it("still delivers the music when the sections can't be read", async () => {
    const audio = [new Uint8Array([1])];
    const sections = [{ name: "", startMs: -1 }];
    const reply = await decodeMusicReply(await bytesOf(Promise.resolve({ metadata, audio, sections })));
    expect(reply).toEqual({ metadata, audio });
  });

  it("keeps sending while the music is being made", async () => {
    vi.useFakeTimers();
    const { promise, resolve } = Promise.withResolvers<MusicReply>();
    const bytes = bytesOf(promise);
    await vi.advanceTimersByTimeAsync(60_000);
    resolve({ metadata, audio: [new Uint8Array([7])] });
    const received = new Uint8Array(await bytes);
    expect([...received.subarray(0, 6)]).toEqual([10, 10, 10, 10, 10, "{".charCodeAt(0)]);
    expect((await decodeMusicReply(received.buffer)).audio).toEqual([new Uint8Array([7])]);
  });

  it("stops when whoever asked has left", async () => {
    vi.useFakeTimers();
    const { promise, resolve } = Promise.withResolvers<MusicReply>();
    await encodeMusicReply(promise).cancel();
    expect(vi.getTimerCount()).toBe(0);
    resolve({ metadata, audio: [new Uint8Array([7])] });
    await promise;
  });

  it("throws what the job threw", async () => {
    expect(await outcomeOf(new MusicGenerationError("Google blocked it."))).toEqual(
      new MusicGenerationError("Google blocked it."),
    );
    expect(await outcomeOf(new MusicCancelledError())).toBeInstanceOf(MusicCancelledError);
    const lost = await outcomeOf(new LyriaUploadNeededError(true));
    expect(lost).toBeInstanceOf(LyriaUploadNeededError);
    expect(lost).toMatchObject({ sessionExpired: true });
  });

  it("does not pass on an unexpected error", async () => {
    const error = await outcomeOf(new TypeError("connect ECONNREFUSED 10.0.0.5"));
    expect(error).toMatchObject({ message: expect.stringContaining("credits are safe") });
    expect(String(error)).not.toContain("10.0.0.5");
  });

  it("notices a reply that breaks off", async () => {
    const bytes = await bytesOf(Promise.resolve({ metadata, audio: [new Uint8Array(100)] }));
    await expect(decodeMusicReply(bytes.slice(0, -1))).rejects.toThrow(/connection broke/);
    await expect(decodeMusicReply(new Uint8Array([10, 10]).buffer)).rejects.toThrow(/could not make/);
  });
});
