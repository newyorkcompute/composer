import { describe, expect, it, vi } from "vitest";
import { MusicCancelledError, MusicGenerationError } from "./errors";
import { createGenerationCompositionPlan } from "@composer/song/composition-plan";
import {
  MAX_DETAILED_STREAM_BASE64_CHUNK_CHARS,
  MAX_DETAILED_STREAM_JSON_CHARS,
  MAX_DETAILED_STREAM_LINE_BYTES,
} from "./elevenlabs-stream-limits";
import { MAX_DETAILED_STREAM_WAVEFORM_SAMPLES } from "@composer/song/music-generation-provenance";
import {
  consumeDetailedMusicStream,
  createDetailedStreamAccumulator,
  mergeDetailedStreamProviderSongId,
} from "./elevenlabs-stream";
import { encodeNdjsonEvent, encodeSseFrame } from "./elevenlabs-stream.test-helpers";

function splitEvery(value: string, size: number): Uint8Array[] {
  const chunks: Uint8Array[] = [];
  for (let index = 0; index < value.length; index += size) {
    chunks.push(new TextEncoder().encode(value.slice(index, index + size)));
  }
  return chunks;
}

function streamFromChunks(chunks: Uint8Array[]): ReadableStream<Uint8Array> {
  let index = 0;
  return new ReadableStream<Uint8Array>({
    pull(controller) {
      if (index >= chunks.length) {
        controller.close();
        return;
      }
      controller.enqueue(chunks[index]);
      index += 1;
    },
  });
}

function audioChunkEvent(bytes: Uint8Array, eventName = "audio_chunk") {
  const encoded = Buffer.from(bytes).toString("base64");
  return encodeSseFrame({
    event: eventName,
    data: JSON.stringify({ audio_base64: encoded }),
  });
}

function completionFrame() {
  return encodeSseFrame({ event: "done", data: "[DONE]" });
}

function feedString(
  accumulator: ReturnType<typeof createDetailedStreamAccumulator>,
  value: string,
  chunkSize = 1024,
): void {
  for (const chunk of splitEvery(value, chunkSize)) {
    accumulator.feed(chunk);
  }
}

describe("elevenlabs-stream", () => {
  it("parses fragmented SSE frames with CRLF, comments, multiline data, and UTF-8 splits", () => {
    const plan = createGenerationCompositionPlan([
      {
        text: "[Intro] café",
        durationMs: 5000,
        positiveStyles: ["ambient"],
        negativeStyles: [],
      },
    ]);
    const audio = Uint8Array.from([1, 2, 3, 4]);
    const payload = [
      ": heartbeat\r\n",
      encodeSseFrame({
        event: "composition_plan",
        id: "ignored",
        data: JSON.stringify({
          composition_plan: {
            chunks: plan.chunks
              .filter((chunk) => chunk.kind === "generation")
              .map((chunk) => ({
                text: chunk.text,
                duration_ms: chunk.durationMs,
                positive_styles: chunk.positiveStyles,
                negative_styles: chunk.negativeStyles,
              })),
          },
        }),
      }),
      audioChunkEvent(audio),
      completionFrame(),
    ].join("");

    const accumulator = createDetailedStreamAccumulator();
    feedString(accumulator, payload, 3);
    accumulator.finish();

    expect(accumulator.providerCompositionPlan).toEqual(plan);
    expect(accumulator.finalize()).toEqual(audio);
    expect(accumulator.completed).toBe(true);
  });

  it("parses NDJSON events and nested JSON string payloads", () => {
    const audio = Uint8Array.from([9, 9]);
    const payload = [
      encodeNdjsonEvent({
        type: "song_metadata",
        song_metadata: { title: "Night Drive", genres: ["synthwave"] },
      }),
      encodeNdjsonEvent(
        JSON.stringify({
          message_type: "audio",
          audio: Buffer.from(audio).toString("base64"),
        }),
      ),
      encodeNdjsonEvent({ event: "completed" }),
    ].join("");

    const accumulator = createDetailedStreamAccumulator();
    feedString(accumulator, payload, 5);
    accumulator.finish();

    expect(accumulator.songMetadata).toMatchObject({
      title: "Night Drive",
      genres: ["synthwave"],
    });
    expect(accumulator.finalize()).toEqual(audio);
  });

  it("derives event type from SSE event name when payload type differs", () => {
    const audio = Uint8Array.from([7]);
    const payload = [
      encodeSseFrame({
        event: "waveform_visual",
        data: JSON.stringify({ type: "ignored", waveform_visual: [1, 2, 3] }),
      }),
      audioChunkEvent(audio, "audio"),
      completionFrame(),
    ].join("");

    const accumulator = createDetailedStreamAccumulator();
    feedString(accumulator, payload);
    accumulator.finish();

    expect(accumulator.waveformVisual).toEqual([1, 2, 3]);
    expect(accumulator.finalize()).toEqual(audio);
  });

  it("skips unknown well-formed events", () => {
    const audio = Uint8Array.from([1]);
    const payload = [
      encodeSseFrame({
        event: "debug",
        data: JSON.stringify({ type: "debug", foo: "bar" }),
      }),
      audioChunkEvent(audio),
      completionFrame(),
    ].join("");

    const accumulator = createDetailedStreamAccumulator();
    feedString(accumulator, payload);
    accumulator.finish();

    expect(accumulator.finalize()).toEqual(audio);
  });

  it("rejects malformed recognized audio events and invalid base64", () => {
    const accumulator = createDetailedStreamAccumulator();
    expect(() => {
      feedString(
        accumulator,
        [
          encodeSseFrame({
            event: "audio_chunk",
            data: JSON.stringify({ audio_base64: "data:audio/mp3;base64,AAA" }),
          }),
        ].join(""),
      );
      accumulator.finish();
    }).toThrow(/invalid stream audio/i);

    const badPadding = createDetailedStreamAccumulator();
    expect(() => {
      feedString(
        badPadding,
        [
          encodeSseFrame({
            event: "audio_chunk",
            data: JSON.stringify({ audio_base64: "A" }),
          }),
          completionFrame(),
        ].join(""),
      );
      badPadding.finish();
    }).toThrow(/invalid stream audio/i);
  });

  it("processes many complete lines in one read even when aggregate exceeds a 64 KiB line cap", () => {
    const line = ": heartbeat\n";
    const lineBytes = Buffer.byteLength(line, "utf8");
    const maxLineBytes = 64 * 1024;
    const repeatCount = Math.ceil(maxLineBytes / lineBytes) + 1;
    expect(lineBytes * repeatCount).toBeGreaterThan(maxLineBytes);

    const payload =
      line.repeat(repeatCount)
      + audioChunkEvent(Uint8Array.from([1]))
      + completionFrame();
    const accumulator = createDetailedStreamAccumulator({ maxLineBytes });
    feedString(accumulator, payload, 16_384);
    accumulator.finish();

    expect(accumulator.finalize()).toEqual(Uint8Array.from([1]));
  });

  it("accepts a default-limit audio SSE line larger than the old 64 KiB / 512 KiB caps", () => {
    const audio = Uint8Array.from({ length: 400 * 1024 }, (_, index) => index % 256);
    const payload = `${audioChunkEvent(audio)}${completionFrame()}`;
    const dataLine = payload.split("\n").find((line) => line.startsWith("data:"));
    expect(dataLine).toBeDefined();
    const lineBytes = Buffer.byteLength(dataLine ?? "", "utf8");
    expect(lineBytes).toBeGreaterThan(64 * 1024);
    expect(lineBytes).toBeGreaterThan(256 * 1024);
    expect((dataLine ?? "").length).toBeGreaterThan(512 * 1024);
    expect(lineBytes).toBeLessThanOrEqual(MAX_DETAILED_STREAM_LINE_BYTES);
    expect((dataLine ?? "").length).toBeLessThanOrEqual(MAX_DETAILED_STREAM_JSON_CHARS);

    const accumulator = createDetailedStreamAccumulator();
    feedString(accumulator, payload, 16_384);
    accumulator.finish();

    expect(accumulator.finalize()).toEqual(audio);
  });

  it("keeps default line and JSON caps at least as large as a max audio chunk", () => {
    expect(MAX_DETAILED_STREAM_LINE_BYTES).toBeGreaterThan(
      MAX_DETAILED_STREAM_BASE64_CHUNK_CHARS,
    );
    expect(MAX_DETAILED_STREAM_JSON_CHARS).toBeGreaterThanOrEqual(
      MAX_DETAILED_STREAM_LINE_BYTES,
    );
  });

  it("completes a line split across chunks before enforcing partial-line bounds", () => {
    const payload = audioChunkEvent(Uint8Array.from([3, 4])) + completionFrame();
    const splitAt = payload.indexOf("\n") + 1;
    const firstChunk = payload.slice(0, splitAt);
    const secondChunk = payload.slice(splitAt);

    const accumulator = createDetailedStreamAccumulator();
    accumulator.feed(new TextEncoder().encode(firstChunk));
    accumulator.feed(new TextEncoder().encode(secondChunk));
    accumulator.finish();

    expect(accumulator.finalize()).toEqual(Uint8Array.from([3, 4]));
  });

  it("rejects oversized complete lines and multibyte lines by UTF-8 byte length", () => {
    const maxLineBytes = 64 * 1024;
    const oversizedCompleteLine = `data: ${"a".repeat(maxLineBytes)}\n`;
    const completeLineAccumulator = createDetailedStreamAccumulator({
      maxLineBytes,
    });
    expect(() => {
      completeLineAccumulator.feed(new TextEncoder().encode(oversizedCompleteLine));
    }).toThrow(/oversized stream line/i);

    const multibyteChar = "é";
    const overByteCount = Math.floor(maxLineBytes / 2) + 1;
    const multibyteLine = `data: ${multibyteChar.repeat(overByteCount)}\n`;
    expect(Buffer.byteLength(multibyteLine.slice(0, -1), "utf8")).toBeGreaterThan(
      maxLineBytes,
    );
    expect(multibyteLine.length - 1).toBeLessThan(maxLineBytes);
    const multibyteAccumulator = createDetailedStreamAccumulator({
      maxLineBytes,
    });
    expect(() => {
      multibyteAccumulator.feed(new TextEncoder().encode(multibyteLine));
    }).toThrow(/oversized stream line/i);
  });

  it("rejects unterminated lines as soon as the byte bound is exceeded", () => {
    const maxLineBytes = 64 * 1024;
    const oversizedChunk = new TextEncoder().encode(
      "data: " + "a".repeat(maxLineBytes),
    );
    const singleChunkAccumulator = createDetailedStreamAccumulator({
      maxLineBytes,
    });
    expect(() => {
      singleChunkAccumulator.feed(oversizedChunk);
    }).toThrow(/oversized stream line/i);

    const dripAccumulator = createDetailedStreamAccumulator({
      maxLineBytes,
    });
    const payload = "data: " + "a".repeat(maxLineBytes);
    expect(() => {
      for (let index = 0; index < payload.length; index += 32) {
        dripAccumulator.feed(
          new TextEncoder().encode(payload.slice(index, index + 32)),
        );
      }
    }).toThrow(/oversized stream line/i);
  });

  it("preserves specific parser errors through consumeDetailedMusicStream", async () => {
    const malformed = streamFromChunks([
      new TextEncoder().encode(
        encodeSseFrame({
          event: "song_metadata",
          data: "{not-json",
        }),
      ),
    ]);
    await expect(consumeDetailedMusicStream(malformed)).rejects.toMatchObject({
      name: "MusicGenerationError",
      message: "ElevenLabs returned malformed stream metadata.",
    });

    const invalidAudio = streamFromChunks([
      new TextEncoder().encode(
        [
          encodeSseFrame({
            event: "audio_chunk",
            data: JSON.stringify({ audio_base64: "!!!" }),
          }),
          completionFrame(),
        ].join(""),
      ),
    ]);
    await expect(consumeDetailedMusicStream(invalidAudio)).rejects.toMatchObject({
      name: "MusicGenerationError",
      message: "ElevenLabs returned invalid stream audio.",
    });

    const truncated = streamFromChunks(
      splitEvery(audioChunkEvent(Uint8Array.from([1])), 2),
    );
    await expect(consumeDetailedMusicStream(truncated)).rejects.toMatchObject({
      name: "MusicGenerationError",
      message: "ElevenLabs music stream ended before completion.",
    });
  });

  it("enforces parser bounds for lines, frames, events, and json", () => {
    const maxLineBytes = 64 * 1024;
    const longLine = `data: ${"a".repeat(maxLineBytes + 1)}`;
    const lineAccumulator = createDetailedStreamAccumulator({ maxLineBytes });
    expect(() => {
      feedString(lineAccumulator, `${longLine}\n\n`);
      lineAccumulator.finish();
    }).toThrow(/oversized stream line/i);

    const maxFrameBytes = 256 * 1024;
    const bigFrame = [
      "event: audio_chunk",
      ...Array.from({ length: 5 }, () => `data: ${"a".repeat(60_000)}`),
      "",
      "",
    ].join("\n");
    const frameAccumulator = createDetailedStreamAccumulator({
      maxLineBytes: maxFrameBytes,
      maxFrameBytes,
    });
    expect(() => {
      feedString(frameAccumulator, bigFrame);
      frameAccumulator.finish();
    }).toThrow(/oversized stream frame/i);

    const jsonAccumulator = createDetailedStreamAccumulator({
      maxJsonChars: 32,
    });
    expect(() => {
      feedString(
        jsonAccumulator,
        encodeSseFrame({
          event: "song_metadata",
          data: JSON.stringify({ title: "x".repeat(40) }),
        }),
      );
      jsonAccumulator.finish();
    }).toThrow(/oversized stream metadata/i);

    let manyEvents = "";
    for (let index = 0; index <= 3; index += 1) {
      manyEvents += encodeSseFrame({
        event: "song_metadata",
        data: JSON.stringify({ type: "song_metadata", title: `Song ${index}` }),
      });
    }
    manyEvents += `${audioChunkEvent(Uint8Array.from([1]))}${completionFrame()}`;
    const eventsAccumulator = createDetailedStreamAccumulator({
      maxEvents: 3,
    });
    expect(() => {
      feedString(eventsAccumulator, manyEvents);
      eventsAccumulator.finish();
    }).toThrow(/too many stream events/i);
  });

  it("rejects oversized encoded audio chunks and decoded totals", () => {
    const oversizedChunk = "A".repeat(12);
    const chunkAccumulator = createDetailedStreamAccumulator({
      maxBase64ChunkChars: 8,
    });
    expect(() => {
      feedString(
        chunkAccumulator,
        [
          encodeSseFrame({
            event: "audio_chunk",
            data: JSON.stringify({ audio_base64: oversizedChunk }),
          }),
          completionFrame(),
        ].join(""),
      );
      chunkAccumulator.finish();
    }).toThrow(/oversized stream audio/i);

    const badPadding = createDetailedStreamAccumulator();
    expect(() => {
      feedString(
        badPadding,
        [
          encodeSseFrame({
            event: "audio_chunk",
            data: JSON.stringify({ audio_base64: "A" }),
          }),
          completionFrame(),
        ].join(""),
      );
      badPadding.finish();
    }).toThrow(/invalid stream audio/i);

    const totalAccumulator = createDetailedStreamAccumulator({
      maxDecodedAudioBytes: 3,
    });
    expect(() => {
      feedString(
        totalAccumulator,
        `${audioChunkEvent(Uint8Array.from([1, 2]))}${audioChunkEvent(Uint8Array.from([3, 4]))}${completionFrame()}`,
      );
      totalAccumulator.finish();
    }).toThrow(/per-file import limit/i);
  });

  it("recognizes a bare [DONE] completion line", () => {
    const audio = Uint8Array.from([5, 6]);
    const payload = [
      audioChunkEvent(audio),
      "[DONE]\n",
    ].join("");

    const accumulator = createDetailedStreamAccumulator();
    feedString(accumulator, payload);
    accumulator.finish();

    expect(accumulator.completed).toBe(true);
    expect(accumulator.finalize()).toEqual(audio);
  });

  it("ignores replayed SSE event ids but still processes events without ids", () => {
    const firstAudio = Uint8Array.from([1]);
    const replayAudio = Uint8Array.from([9, 9, 9]);
    const secondAudio = Uint8Array.from([2]);

    const payload = [
      encodeSseFrame({
        id: "evt-1",
        event: "audio_chunk",
        data: JSON.stringify({
          audio_base64: Buffer.from(firstAudio).toString("base64"),
        }),
      }),
      encodeSseFrame({
        id: "evt-1",
        event: "audio_chunk",
        data: JSON.stringify({
          audio_base64: Buffer.from(replayAudio).toString("base64"),
        }),
      }),
      encodeSseFrame({
        event: "audio_chunk",
        data: JSON.stringify({
          audio_base64: Buffer.from(secondAudio).toString("base64"),
        }),
      }),
      completionFrame(),
    ].join("");

    const accumulator = createDetailedStreamAccumulator();
    feedString(accumulator, payload);
    accumulator.finish();

    expect(accumulator.finalize()).toEqual(
      Uint8Array.from([...firstAudio, ...secondAudio]),
    );
  });

  it("concatenates independently padded base64 audio chunks", () => {
    const chunkA = Uint8Array.from([1, 2]);
    const chunkB = Uint8Array.from([3]);
    const payload = [
      encodeSseFrame({
        event: "audio_chunk",
        data: JSON.stringify({
          audio_base64: Buffer.from(chunkA).toString("base64"),
        }),
      }),
      encodeSseFrame({
        event: "audio_chunk",
        data: JSON.stringify({
          audio_base64: Buffer.from(chunkB).toString("base64"),
        }),
      }),
      completionFrame(),
    ].join("");

    const accumulator = createDetailedStreamAccumulator();
    feedString(accumulator, payload);
    accumulator.finish();

    expect(accumulator.finalize()).toEqual(Uint8Array.from([1, 2, 3]));
  });

  it("extracts structured provider errors with bounded diagnostics", async () => {
    const correctedPlan = createGenerationCompositionPlan([
      {
        text: "Safer intro",
        durationMs: 5000,
        positiveStyles: ["ambient"],
        negativeStyles: [],
      },
    ]);
    const providerError = streamFromChunks(
      splitEvery(
        encodeSseFrame({
          event: "error",
          data: JSON.stringify({
            message: "Invalid plan",
            request_id: "req-stream-1",
            prompt_suggestion: "Use simpler styles.",
            composition_plan_suggestion: {
              chunks: correctedPlan.chunks
                .filter((chunk) => chunk.kind === "generation")
                .map((chunk) => ({
                  text: chunk.text,
                  duration_ms: chunk.durationMs,
                  positive_styles: chunk.positiveStyles,
                  negative_styles: chunk.negativeStyles,
                })),
            },
            raw_secret: "never-forward",
          }),
        }),
        7,
      ),
    );

    await expect(consumeDetailedMusicStream(providerError)).rejects.toMatchObject({
      name: "MusicGenerationError",
      message: "Invalid plan",
      requestId: "req-stream-1",
      promptSuggestion: "Use simpler styles.",
      compositionPlanSuggestion: correctedPlan,
    });
  });

  it("merges cumulative song metadata with bounded dedupe during parsing", () => {
    const payload = [
      encodeSseFrame({
        event: "song_metadata",
        data: JSON.stringify({
          song_metadata: {
            title: "Original",
            genres: ["Rock"],
            explicit: false,
          },
        }),
      }),
      encodeSseFrame({
        event: "song_metadata",
        data: JSON.stringify({
          song_metadata: {
            title: "Ignored",
            genres: ["rock", "Jazz"],
            explicit: true,
          },
        }),
      }),
      audioChunkEvent(Uint8Array.from([1])),
      completionFrame(),
    ].join("");

    const accumulator = createDetailedStreamAccumulator();
    feedString(accumulator, payload);
    accumulator.finish();

    expect(accumulator.songMetadata).toMatchObject({
      title: "Original",
      genres: ["Rock", "Jazz"],
      explicit: true,
    });
  });

  it("requires explicit completion and provider errors fail safely", async () => {
    const truncated = streamFromChunks(
      splitEvery(audioChunkEvent(Uint8Array.from([1])), 2),
    );
    await expect(consumeDetailedMusicStream(truncated)).rejects.toThrow(
      /ended before completion/i,
    );

    const providerError = streamFromChunks(
      splitEvery(
        encodeSseFrame({
          event: "error",
          data: JSON.stringify({ message: "quota exceeded" }),
        }),
        4,
      ),
    );
    await expect(consumeDetailedMusicStream(providerError)).rejects.toBeInstanceOf(
      MusicGenerationError,
    );
  });

  it("supports cancellation on stalled fragmented streams without completing", async () => {
    const controller = new AbortController();
    const partialPayload = audioChunkEvent(Uint8Array.from([1, 2]));
    const stream = new ReadableStream<Uint8Array>({
      start(streamController) {
        for (const chunk of splitEvery(partialPayload, 3)) {
          streamController.enqueue(chunk);
        }
      },
      pull(streamController) {
        controller.abort();
        streamController.close();
      },
    });

    await expect(
      consumeDetailedMusicStream(stream, { externalSignal: controller.signal }),
    ).rejects.toBeInstanceOf(MusicCancelledError);
  });

  it("rejects when onEvent callbacks throw and aborts the reader", async () => {
    const onEvent = vi.fn(() => {
      throw new Error("progress callback exploded");
    });
    const stream = streamFromChunks(
      splitEvery(
        `${audioChunkEvent(Uint8Array.from([1]))}${completionFrame()}`,
        5,
      ),
    );

    await expect(
      consumeDetailedMusicStream(stream, { onEvent }),
    ).rejects.toThrow(/progress callback exploded/i);
    expect(onEvent).toHaveBeenCalled();
  });

  it("supports reader failures without leaving dangling locks", async () => {
    const failingStream = new ReadableStream<Uint8Array>({
      pull() {
        throw new Error("reader exploded");
      },
    });
    await expect(consumeDetailedMusicStream(failingStream)).rejects.toMatchObject({
      name: "MusicGenerationError",
    });
  });

  it("merges provider song IDs without overriding conflicting header IDs", () => {
    expect(
      mergeDetailedStreamProviderSongId({
        headerSongId: "header-song",
        streamSongId: "stream-song",
      }),
    ).toEqual({
      providerSongId: "header-song",
      streamProviderSongId: "stream-song",
      providerSongIdConflict: true,
    });

    expect(
      mergeDetailedStreamProviderSongId({
        streamSongId: "stream-song",
      }),
    ).toEqual({
      providerSongId: "stream-song",
      streamProviderSongId: "stream-song",
      providerSongIdConflict: false,
    });
  });

  it("rejects completion when decoded audio bytes are zero", () => {
    const payload = completionFrame();
    const accumulator = createDetailedStreamAccumulator();
    feedString(accumulator, payload);
    expect(() => accumulator.finish()).toThrow(/empty or invalid/i);
  });

  it.each([
    ["song_metadata", JSON.stringify("metadata-only-string")],
    ["song_metadata", { genres: Array.from({ length: 200 }, (_, i) => `genre ${i}`) }],
    ["composition_plan", { composition_plan: { chunks: "none" } }],
    ["word_timestamps", { words_timestamps: [{ word: "la", start_ms: 900, end_ms: -1 }] }],
    [
      "waveform_visual",
      { waveform_visual: Array(MAX_DETAILED_STREAM_WAVEFORM_SAMPLES + 1).fill(1) },
    ],
    ["song_id", { song_id: 7 }],
  ])("keeps the paid song when its %s can't be read", (event, payload) => {
    const accumulator = createDetailedStreamAccumulator();
    feedString(
      accumulator,
      `${encodeSseFrame({ event, data: JSON.stringify(payload) })}${audioChunkEvent(
        Uint8Array.from([1, 2]),
      )}${completionFrame()}`,
    );
    accumulator.finish();
    expect(accumulator.finalize()).toEqual(Uint8Array.from([1, 2]));
  });

  it("ignores feed chunks after cancel", () => {
    const accumulator = createDetailedStreamAccumulator();
    feedString(accumulator, audioChunkEvent(Uint8Array.from([1])));
    accumulator.cancel();
    expect(() => accumulator.feed(new Uint8Array([9, 9]))).not.toThrow();
  });

  it("maps parse-timeout abort to a generation timeout", async () => {
    const external = new AbortController();
    const timeout = new AbortController();
    const stream = new ReadableStream<Uint8Array>({
      pull() {
        return new Promise(() => {});
      },
    });

    const promise = consumeDetailedMusicStream(stream, {
      signal: timeout.signal,
      externalSignal: external.signal,
    });
    timeout.abort();

    await expect(promise).rejects.toMatchObject({
      name: "MusicGenerationError",
      message: "ElevenLabs music generation timed out.",
    });
  });

  it("forgets the id of a frame without data", () => {
    const frame = (byte: number) => audioChunkEvent(Uint8Array.from([byte]));
    const accumulator = createDetailedStreamAccumulator();
    feedString(accumulator, `id: 7\n\n${frame(1)}id: 7\n\n${frame(2)}${completionFrame()}`);
    accumulator.finish();
    expect(accumulator.finalize()).toEqual(Uint8Array.from([1, 2]));
  });

  it.each([
    ["AQ", true],
    ["AQI", true],
    ["AQ==", true],
    ["AQ=", false],
    ["AQIDB", false],
    ["==", false],
  ])("reads base64 with or without its padding: %s", (audio, valid) => {
    const feed = () =>
      feedString(
        createDetailedStreamAccumulator(),
        encodeSseFrame({ event: "audio_chunk", data: JSON.stringify({ audio_base64: audio }) }),
      );
    if (valid) expect(feed).not.toThrow();
    else expect(feed).toThrow("invalid stream audio");
  });
});
