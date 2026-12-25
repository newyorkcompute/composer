import { describe, expect, it, vi } from "vitest";

import { toElevenLabsCompositionPlan } from "./elevenlabs-plan";
import {
  buildExtendPlan,
  buildReferencePlan,
  buildReplacePlan,
  extendElevenLabsSong,
  followElevenLabsReference,
  replaceElevenLabsSection,
} from "./elevenlabs-song";

const windowMs = { startMs: 2_000, endMs: 12_000 };

describe("buildReplacePlan", () => {
  it("keeps the audio on both sides of the replaced section", () => {
    expect(
      buildReplacePlan({
        songId: "song-1",
        windowMs,
        rangeMs: { startMs: 5_000, endMs: 9_000 },
        replacement: {
          text: "[Chorus] Bigger drums",
          positiveStyles: ["anthemic"],
          negativeStyles: ["sparse"],
        },
      }).chunks,
    ).toEqual([
      { kind: "audioReference", songId: "song-1", rangeMs: { startMs: 2_000, endMs: 5_000 } },
      {
        kind: "generation",
        text: "[Chorus] Bigger drums",
        durationMs: 4_000,
        positiveStyles: ["anthemic"],
        negativeStyles: ["sparse"],
      },
      { kind: "audioReference", songId: "song-1", rangeMs: { startMs: 9_000, endMs: 12_000 } },
    ]);
  });

  it("reuses nothing when the whole window is replaced", () => {
    const { chunks } = buildReplacePlan({
      songId: "song-1",
      windowMs,
      rangeMs: windowMs,
      replacement: { text: "[Full clip]", positiveStyles: ["warm"] },
    });
    expect(chunks.map(({ kind }) => kind)).toEqual(["generation"]);
  });

  it("refuses to keep a piece that is too short", () => {
    expect(() =>
      buildReplacePlan({
        songId: "song-1",
        windowMs,
        rangeMs: { startMs: 2_040, endMs: 8_000 },
        replacement: { text: "[Edit]", positiveStyles: ["warm"] },
      }),
    ).toThrow(/too short to keep unchanged/);
  });
});

describe("buildExtendPlan", () => {
  it.each([
    ["start", 2_000, ["new", [2_000, 12_000]]],
    ["middle", 6_000, [[2_000, 6_000], "new", [6_000, 12_000]]],
    ["end", 12_000, [[2_000, 12_000], "new"]],
  ] as const)("keeps the audio around a new part at the %s", (place, atMs, expected) => {
    const { chunks } = buildExtendPlan({
      songId: "song-1",
      place,
      atMs,
      windowMs,
      addedMs: 8_000,
      prompt: "[Breakdown] only pads",
      lyrics: "Stay a while",
    });
    expect(
      chunks.map((chunk) =>
        chunk.kind === "generation" ? "new" : [chunk.rangeMs.startMs, chunk.rangeMs.endMs],
      ),
    ).toEqual(expected);
    expect(chunks.find(({ kind }) => kind === "generation")).toMatchObject({
      durationMs: 8_000,
      text: "[Breakdown] only pads\nStay a while",
    });
  });
});

describe("buildReferencePlan", () => {
  const input = {
    songId: "source-song",
    rangeMs: { startMs: 1_000, endMs: 5_000 },
    musicLengthMs: 8_000,
    part: { text: "[Layer] Driving drums", positiveStyles: ["driving"], negativeStyles: ["slow"] },
    strength: "xhigh" as const,
  };

  it("names the reference on the new part, as ElevenLabs expects it", () => {
    expect(toElevenLabsCompositionPlan(buildReferencePlan(input))).toEqual({
      chunks: [
        {
          text: "[Layer] Driving drums",
          duration_ms: 8_000,
          positive_styles: ["driving"],
          negative_styles: ["slow"],
          conditioning_ref: {
            song_id: "source-song",
            range: { start_ms: 1_000, end_ms: 5_000 },
          },
          condition_strength: "xhigh",
        },
      ],
    });
  });

  it("avoids vocals for an instrumental, within the limit on styles", () => {
    const negativeStyles = Array.from({ length: 50 }, (_, index) => `style ${index}`);
    const [chunk] = buildReferencePlan({
      ...input,
      part: { ...input.part, negativeStyles },
      forceInstrumental: true,
    }).chunks;
    expect(chunk).toMatchObject({ negativeStyles: ["vocals", ...negativeStyles.slice(0, 49)] });
  });
});

describe("changing a song", () => {
  const audio = Uint8Array.from([1, 2, 3]);
  const setup = (headers: Record<string, string> = { "song-id": "new-song" }) => {
    const fetchMusic = vi.fn<typeof fetch>(async () => new Response(audio, { headers }));
    return { fetchMusic, deps: { apiKey: "test-key", fetch: fetchMusic } };
  };
  const replace = {
    requestId: "request-1",
    songId: "song-1",
    windowMs,
    rangeMs: { startMs: 5_000, endMs: 9_000 },
    replacement: { text: "[Edit]", positiveStyles: [] },
  };

  it("returns the new song and what it was made from", async () => {
    const { deps, fetchMusic } = setup();
    const results = [
      await replaceElevenLabsSection(replace, deps),
      await extendElevenLabsSong(
        {
          requestId: "request-1",
          songId: "song-1",
          windowMs,
          place: "end",
          atMs: 12_000,
          addedMs: 8_000,
          prompt: "An outro",
        },
        deps,
      ),
      await followElevenLabsReference(
        {
          requestId: "request-1",
          songId: "song-1",
          rangeMs: windowMs,
          musicLengthMs: 8_000,
          part: { text: "Drums", positiveStyles: [] },
          strength: "high",
        },
        deps,
      ),
    ];
    for (const result of results) {
      expect(result.audio).toEqual(audio);
      expect(result.metadata).toMatchObject({
        clientRequestId: "request-1",
        sourceProviderSongId: "song-1",
        providerSongId: "new-song",
      });
    }
    expect(results.map(({ metadata }) => metadata.generationMode)).toEqual([
      "inpaint",
      "inpaint",
      "referenceConditioning",
    ]);
    for (const [url, init] of fetchMusic.mock.calls) {
      expect(url).toBe("https://api.elevenlabs.io/v1/music?output_format=mp3_48000_192");
      expect(JSON.parse(String(init?.body))).toMatchObject({ store_for_inpainting: true });
    }
  });

  it("fails when an edit can't be edited again", async () => {
    await expect(replaceElevenLabsSection(replace, setup({}).deps)).rejects.toThrow(
      /did not return a reusable song ID/,
    );
  });
});
