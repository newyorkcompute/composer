import { describe, expect, it, vi } from "vitest";

import { directLyria } from "./lyria-service";

const requestId = "00000000-0000-4000-8000-000000000001";
const audio = { bytes: new Uint8Array([9]), mimeType: "audio/wav" as const };

describe("directLyria", () => {
  const rangeMs = { startMs: 0, endMs: 10_000 };
  const song = { readAudio: async () => audio };

  it.each([
    ["generate", (lyria) => lyria.generate({ requestId, prompt: "Jazz", musicLengthMs: 60_000 })],
    [
      "replaceSection",
      (lyria) =>
        lyria.replaceSection({ requestId, song, musicLengthMs: 60_000, rangeMs, prompt: "Jazz" }),
    ],
    [
      "extend",
      (lyria) =>
        lyria.extend({
          requestId,
          song,
          songMs: 60_000,
          addedMs: 10_000,
          place: "end",
          atMs: 60_000,
          prompt: "Jazz",
        }),
    ],
    [
      "followReference",
      (lyria) =>
        lyria.followReference({
          requestId,
          reference: audio,
          prompt: "Jazz",
          musicLengthMs: 60_000,
          rangeMs,
        }),
    ],
    [
      "addPart",
      (lyria) =>
        lyria.addPart({
          requestId,
          mix: audio.bytes,
          description: "Jazz",
          part: "Bass",
          otherParts: "Drums",
          durationMs: 10_000,
          tempoBpm: 120,
        }),
    ],
  ] satisfies [string, (lyria: ReturnType<typeof directLyria>) => Promise<unknown>][])(
    "sends %s to Google with the user's key",
    async (_job, run) => {
      const send = vi.fn<typeof fetch>(async () =>
        Response.json({ id: "1", output_audio: { data: Buffer.from("song").toString("base64") } }),
      );
      await run(directLyria({ apiKey: "key", fetch: send }));
      const [url, init] = send.mock.calls[0]!;
      expect(String(url)).toContain("googleapis.com");
      expect(new Headers(init?.headers).get("x-goog-api-key")).toBe("key");
      expect(String(init?.body)).toContain("Jazz");
    },
  );
});
