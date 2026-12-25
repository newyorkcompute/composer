import { describe, expect, it, vi } from "vitest";

import { buildStoreOnlyZip, MP3_FRAME_BYTES } from "./elevenlabs-stem-zip.test-helpers";
import { splitElevenLabsStems } from "./elevenlabs-stems";

const song = {
  requestId: "request-1",
  bytes: MP3_FRAME_BYTES,
  mimeType: "audio/mpeg",
  filename: "song.mp3",
};
const zip = (...names: string[]) =>
  new Response(
    Buffer.from(buildStoreOnlyZip(names.map((name) => ({ name, data: MP3_FRAME_BYTES })))),
    { headers: { "request-id": "provider-1" } },
  );

describe("splitElevenLabsStems", () => {
  it.each([
    [true, "two_stems_v1"],
    [false, "six_stems_v1"],
  ])("returns the stems (vocals only: %s)", async (vocalsOnly, variation) => {
    const fetchMusic = vi.fn<typeof fetch>(async () => zip("vocals.mp3", "drums.mp3"));
    const { stems, metadata } = await splitElevenLabsStems(
      { ...song, vocalsOnly },
      { apiKey: "test-key", fetch: fetchMusic },
    );
    expect(stems.map(({ label }) => label)).toEqual(["vocals", "drums"]);
    expect(metadata).toEqual({
      clientRequestId: "request-1",
      generationMode: "stemSeparation",
      providerRequestId: "provider-1",
    });
    const [url, init] = fetchMusic.mock.calls[0];
    expect(url).toBe(
      "https://api.elevenlabs.io/v1/music/stem-separation?output_format=mp3_44100_128",
    );
    expect((init?.body as FormData).get("stem_variation_id")).toBe(variation);
  });

  it("only tries again after a rate limit", async () => {
    const limited = new Response("{}", { status: 429, headers: { "retry-after": "0" } });
    const fetchMusic = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(limited)
      .mockResolvedValueOnce(zip("vocals.mp3"));
    const deps = { apiKey: "test-key", fetch: fetchMusic, sleep: async () => {} };
    await expect(splitElevenLabsStems(song, deps)).resolves.toMatchObject({
      stems: [{ label: "vocals", fileName: "vocals.mp3" }],
    });
    expect(fetchMusic).toHaveBeenCalledTimes(2);

    fetchMusic.mockReset().mockResolvedValue(new Response("{}", { status: 503 }));
    await expect(splitElevenLabsStems(song, deps)).rejects.toThrow();
    expect(fetchMusic).toHaveBeenCalledOnce();
  });
});
