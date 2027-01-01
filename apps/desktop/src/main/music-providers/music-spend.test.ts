import { afterEach, describe, expect, it, vi } from "vitest";

import { ElevenLabsMusicProvider } from "./elevenlabs-music-provider";
import { LyriaMusicProvider } from "./lyria-music-provider";
import { WholeSongProvider } from "./whole-song-provider";

const session = { signal: new AbortController().signal };
const ids = { requestId: "00000000-0000-4000-8000-000000000001", projectGeneration: 1 };
const settings = { resolveApiKey: async () => "key" } as never;

function setup(...responses: Response[]) {
  const fetchMock = vi.fn();
  for (const response of responses) fetchMock.mockResolvedValueOnce(response);
  vi.stubGlobal("fetch", fetchMock);
  const onSpend = vi.fn();
  return {
    onSpend,
    fetchMock,
    lyria: new LyriaMusicProvider({ settings, onSpend }),
    elevenLabs: new ElevenLabsMusicProvider({
      settings,
      finetuneSelection: { resolveForGeneration: async () => null } as never,
      onSpend,
    }),
  };
}

const lyriaSong = () =>
  Response.json({ id: "song-1", output_audio: { data: "AQID", mime_type: "audio/wav" } });

describe("what music requests report as spent", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("counts both requests of a new layer", async () => {
    const { lyria, onSpend } = setup(lyriaSong(), lyriaSong());
    await lyria.addLayer(
      {
        ...ids,
        mix: new Uint8Array([1]),
        durationMs: 60_000,
        tempoBpm: 120,
        description: "a bassline",
        part: "bass",
        otherParts: "the drums",
      } as never,
      session,
    );
    expect(onSpend.mock.calls).toEqual([
      [{ kind: "music", usd: 0.1 }],
      [{ kind: "music", usd: 0.1 }],
    ]);
  });

  it("has its own price for a part from Mureka", async () => {
    const onSpend = vi.fn();
    const mureka = new WholeSongProvider({
      id: "mureka",
      generate: vi.fn(),
      addPart: async (_request, { onCharge }) => {
        onCharge?.();
        return { audio: new Uint8Array([7]), metadata: {} as never };
      },
      settings,
      onSpend,
    });
    expect(await mureka.addLayer({} as never, session)).toMatchObject({ layer: new Uint8Array([7]) });
    expect(onSpend).toHaveBeenCalledExactlyOnceWith({ kind: "music", usd: 0.09 });
  });

  it("counts nothing for a request that is refused", async () => {
    const { lyria, onSpend } = setup(Response.json({ error: {} }, { status: 400 }));
    await expect(
      lyria.generate({ ...ids, prompt: "Pads", musicLengthMs: 60_000 }, session),
    ).rejects.toThrow();
    expect(onSpend).not.toHaveBeenCalled();
  });

  it("prices an ElevenLabs song by its length, and a plan as free", async () => {
    const { elevenLabs, onSpend, fetchMock } = setup(new Response(""), new Response(""));
    const request = { ...ids, prompt: "Pads", musicLengthMs: 120_000 };
    await elevenLabs.draftPlan(request, session).catch(() => undefined);
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(onSpend).not.toHaveBeenCalled();

    await elevenLabs.generate(request, session).catch(() => undefined);
    expect(onSpend).toHaveBeenCalledExactlyOnceWith({ kind: "music", usd: 0.3 });
  });

  it("says when an ElevenLabs edit has no published price", async () => {
    const { elevenLabs, onSpend } = setup(new Response("audio"));
    await elevenLabs
      .extend(
        {
          ...ids,
          assetPath: "assets/a.mp3",
          providerSongId: "song-1",
          sourceWindowMs: { startMs: 0, endMs: 30_000 },
          fileMs: 30_000,
          place: "end",
          atMs: 30_000,
          addedMs: 10_000,
          prompt: "More",
        } as never,
        session,
      )
      .catch(() => undefined);
    expect(onSpend).toHaveBeenCalledExactlyOnceWith({ kind: "music", usd: null });
  });
});
