import { describe, expect, it, vi } from "vitest";

import { MusicCancelledError, type MusicGenerationError } from "./errors";
import { addMurekaPart, generateMurekaMusic } from "./mureka";
import { murekaPartType } from "./mureka-limits";

const REQUEST_ID = "00000000-0000-4000-8000-000000000001";
const FLAC_URL = "https://cdn.mureka.ai/1.flac";
const MP3_URL = "https://cdn.mureka.ai/1.mp3";
const LYRICS = "[Verse]\nCity lights are low";
const TASK = { id: "1436211", status: "preparing" };
const done = (choice: object = {}) => ({
  status: "succeeded",
  choices: [{ index: 0, url: MP3_URL, flac_url: FLAC_URL, ...choice }],
});
const json = (body: unknown, status = 200) => Response.json(body, { status });
const refusal = (status: number, message: string) => json({ error: { message } }, status);
const cutOff = () =>
  new Response(new ReadableStream({ start: (stream) => stream.error(new TypeError("terminated")) }));

/** Runs one song against prepared replies: the submission, the polls and the download, in order. */
function makeSong(
  replies: (Response | Error)[],
  input: Partial<Parameters<typeof generateMurekaMusic>[0]> = {},
  signal?: AbortSignal,
) {
  const fetch = vi.fn(async (_url: string, _init: RequestInit) => {
    const reply = replies.shift();
    if (!reply) throw new Error("Unexpected request");
    if (reply instanceof Error) throw reply;
    return reply;
  });
  const wait = vi.fn(async (_ms: number, waitSignal: AbortSignal) => waitSignal.throwIfAborted());
  const onCharge = vi.fn();
  const song = generateMurekaMusic(
    { requestId: REQUEST_ID, prompt: "90s R&B", musicLengthMs: 180_000, ...input },
    { apiKey: "mureka-key", fetch: fetch as never, wait, onCharge, signal },
  );
  return { song, fetch, wait, onCharge };
}

const sent = (fetch: ReturnType<typeof makeSong>["fetch"]) =>
  JSON.parse(String(fetch.mock.calls[0]![1].body));
const urls = (fetch: ReturnType<typeof makeSong>["fetch"]) => fetch.mock.calls.map(([url]) => url);

describe("a song from Mureka", () => {
  it("is asked for once, waited for and downloaded", async () => {
    const { song, fetch, onCharge } = makeSong(
      [json(TASK), json({ status: "running" }), json(done()), new Response("fLaC")],
      { lyrics: LYRICS },
    );
    const { audio, metadata } = await song;

    expect(new TextDecoder().decode(audio)).toBe("fLaC");
    expect(metadata).toMatchObject({
      provider: "mureka",
      modelId: "mureka-9.6",
      outputFormat: "audio/flac",
      providerRequestId: "1436211",
      lyrics: LYRICS,
    });
    expect(sent(fetch)).toEqual({
      model: "mureka-9.6",
      lyrics: LYRICS,
      prompt: "90s R&B",
      duration: 180,
      n: 1,
    });
    expect(urls(fetch)).toEqual([
      "https://api.mureka.ai/v1/song/generate",
      "https://api.mureka.ai/v1/song/query/1436211",
      "https://api.mureka.ai/v1/song/query/1436211",
      FLAC_URL,
    ]);
    expect(onCharge).toHaveBeenCalledOnce();
  });

  it.each([{}, { forceInstrumental: true, lyrics: LYRICS }])(
    "is an instrumental from the other address with %j",
    async (input) => {
      const { song, fetch } = makeSong([json(TASK), json(done()), new Response("fLaC")], input);
      expect((await song).metadata.lyrics).toBeUndefined();
      expect(urls(fetch).slice(0, 2)).toEqual([
        "https://api.mureka.ai/v1/instrumental/generate",
        "https://api.mureka.ai/v1/instrumental/query/1436211",
      ]);
      expect(sent(fetch)).not.toHaveProperty("lyrics");
    },
  );

  it("keeps the key away from the download link", async () => {
    const { song, fetch } = makeSong([json(TASK), json(done()), new Response("fLaC")]);
    await song;
    const authorization = fetch.mock.calls.map(
      ([, { headers }]) => (headers as Record<string, string>).Authorization,
    );
    expect(authorization).toEqual(["Bearer mureka-key", "Bearer mureka-key", undefined]);
  });

  it.each([undefined, "", null])("is an MP3 when the FLAC link is %j", async (flac_url) => {
    const { song, fetch } = makeSong([json(TASK), json(done({ flac_url })), new Response("ID3")]);
    expect((await song).metadata.outputFormat).toBe("audio/mpeg");
    expect(fetch.mock.lastCall![0]).toBe(MP3_URL);
  });

  it.each([
    [8_000, 120],
    [150_200, 151],
    [600_000, 300],
  ])("of %i ms is asked for as %i seconds", async (musicLengthMs, seconds) => {
    const { song, fetch } = makeSong([json(TASK), json(done()), new Response("fLaC")], {
      musicLengthMs,
    });
    await song;
    expect(sent(fetch).duration).toBe(seconds);
  });

  const redirect = (location: string) => new Response(null, { status: 302, headers: { location } });

  it("follows the download link to another https address", async () => {
    const { song, fetch } = makeSong([json(TASK), json(done()), redirect("/2.flac"), new Response("fLaC")]);
    expect(new TextDecoder().decode((await song).audio)).toBe("fLaC");
    expect(urls(fetch).slice(2)).toEqual([FLAC_URL, "https://cdn.mureka.ai/2.flac"]);
    // Otherwise fetch follows redirects by itself, before anyone can check them.
    expect(fetch.mock.calls.slice(2).map(([, { redirect: mode }]) => mode)).toEqual(["manual", "manual"]);
  });

  it.each(["http://192.168.1.1/reboot", "file:///etc/passwd", "http://"])("is not downloaded from %s", async (location) => {
    const { song, fetch } = makeSong([json(TASK), json(done()), redirect(location)]);
    await expect(song).rejects.toThrow("not secure");
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it("is given up when the download only leads elsewhere", async () => {
    const { song, fetch } = makeSong([json(TASK), json(done()), ...Array.from({ length: 9 }, () => redirect("/again"))]);
    await expect(song).rejects.toThrow("too often");
    expect(fetch).toHaveBeenCalledTimes(8);
  });

  it("is given up when the audio is far too large", async () => {
    let sentMegabytes = 0;
    const endless = new ReadableStream<Uint8Array>({
      pull: (stream) => {
        sentMegabytes += 1;
        stream.enqueue(new Uint8Array(1024 * 1024));
      },
    });
    const { song, fetch } = makeSong([json(TASK), json(done()), new Response(endless)]);
    await expect(song).rejects.toThrow("Mureka returned more than 64 MB of audio.");
    expect(sentMegabytes).toBeLessThan(70);
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it("passes on Mureka's own words briefly and without the key", async () => {
    const { song } = makeSong([refusal(400, `Bad key mureka-key. ${"x".repeat(5_000)}`)]);
    const error: Error = await song.then(() => new Error("made"), (reason) => reason);
    expect(error.message).toMatch(/^Bad key \[REDACTED\]\. x+$/);
    expect(error.message).toHaveLength(2_000);
  });

  it("says when its sections play", async () => {
    const lyrics_sections = [
      { section_type: "verse", start: 9_800, end: 40_900, lines: [] },
      { section_type: "pre-chorus", start: 40_900, end: 52_000 },
    ];
    const { song } = makeSong([json(TASK), json(done({ lyrics_sections })), new Response("fLaC")], {
      lyrics: LYRICS,
    });
    expect((await song).sections).toEqual([
      { name: "Verse", startMs: 9_800, endMs: 40_900 },
      { name: "Pre-chorus", startMs: 40_900, endMs: 52_000 },
    ]);
  });

  it.each([
    [[{ section_type: "verse", start: 5_000, end: 5_000 }]],
    [[{ section_type: "verse", start: 9_000, end: 9_500 }, { section_type: "chorus", start: 10, end: 20 }]],
    [[{ name: "verse" }]],
  ])("still arrives when its sections make no sense: %j", async (lyrics_sections) => {
    const { song } = makeSong([json(TASK), json(done({ lyrics_sections })), new Response("fLaC")], {
      lyrics: LYRICS,
    });
    expect(await song).not.toHaveProperty("sections");
  });
});

describe("what is refused before anything is sent", () => {
  it.each([
    [{ forceInstrumental: false }, "Write lyrics"],
    [{ prompt: "a".repeat(1_030) }, "Shorten the prompt by at least 6 characters"],
  ])("%j", async (input, text) => {
    const { song, fetch } = makeSong([], input);
    await expect(song).rejects.toThrow(text);
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe("when Mureka is busy or out of reach", () => {
  it("waits for its turn, however often it is told to", async () => {
    const busy = () => refusal(429, "Rate limit reached for requests");
    const { song, fetch } = makeSong([
      ...Array.from({ length: 8 }, busy),
      json(TASK),
      json(done()),
      new Response("fLaC"),
    ]);
    await song;
    expect(fetch).toHaveBeenCalledTimes(11);
  });

  it.each([new TypeError("fetch failed"), refusal(500, "Server error"), refusal(503, "Overloaded")])(
    "never asks for a song twice, since both could be charged: %s",
    async (reply) => {
      const { song, fetch } = makeSong([reply]);
      await expect(song).rejects.toThrow(/charge|Server error|Overloaded/);
      expect(fetch).toHaveBeenCalledOnce();
    },
  );

  it("counts a song whose acceptance was cut off as charged", async () => {
    const { song, onCharge } = makeSong([cutOff()]);
    await expect(song).rejects.toThrow("check the billing page");
    expect(onCharge).toHaveBeenCalledOnce();
  });

  it("goes on with a song it has when a poll or the download fails", async () => {
    const { song } = makeSong([
      json(TASK),
      new TypeError("fetch failed"),
      refusal(503, "Overloaded"),
      json(done()),
      cutOff(),
      new Response("fLaC"),
    ]);
    expect(new TextDecoder().decode((await song).audio)).toBe("fLaC");
  });
});

describe("what a failed song says and costs", () => {
  it.each([
    [401, "Invalid Authentication", "did not accept the API key"],
    [403, "Forbidden", "does not work in your region"],
    [429, "You exceeded your current quota, please check your billing details", "run out of API credit"],
    [400, "Invalid lyrics", "Invalid lyrics"],
  ])("explains %i %s", async (status, message, text) => {
    const { song, fetch, onCharge } = makeSong([refusal(status, message)]);
    await expect(song).rejects.toThrow(text);
    expect(fetch).toHaveBeenCalledOnce();
    expect(onCharge).not.toHaveBeenCalled();
  });

  it.each(["failed", "timeouted", "cancelled"])("stops waiting for a task that %s", async (status) => {
    const { song, onCharge } = makeSong([json(TASK), json({ status, failed_reason: "Bad words" })]);
    await expect(song).rejects.toThrow("could not make this song (Bad words)");
    expect(onCharge).not.toHaveBeenCalled();
  });

  it("is charged when the user stops it halfway", async () => {
    const controller = new AbortController();
    const { song, wait, onCharge } = makeSong([json(TASK)], {}, controller.signal);
    wait.mockImplementation(async (_ms, signal) => {
      controller.abort();
      signal.throwIfAborted();
    });
    await expect(song).rejects.toThrow(MusicCancelledError);
    expect(onCharge).toHaveBeenCalledOnce();
  });
});

describe("a part from Mureka", () => {
  const addPart = (replies: Response[], input: Partial<Parameters<typeof addMurekaPart>[0]> = {}) => {
    const fetch = vi.fn(async (_url: string, _init: RequestInit) => replies.shift()!);
    const onCharge = vi.fn();
    const part = addMurekaPart(
      {
        requestId: REQUEST_ID,
        part: "synth bass",
        description: "a warm bassline",
        tempoBpm: 96,
        mix: { data: new Uint8Array([1, 2]), type: "audio/mp4" },
        ...input,
      },
      { apiKey: "mureka-key", fetch: fetch as never, wait: async () => undefined, onCharge },
    );
    return { part, fetch, onCharge };
  };

  it("is written over the uploaded mix, and charged once", async () => {
    const { part, fetch, onCharge } = addPart([
      json({ id: "file-1" }),
      json(TASK),
      json(done({ flac_url: undefined, wav_url: "https://cdn.mureka.ai/1.wav" })),
      new Response("RIFF"),
    ]);
    const { audio, metadata } = await part;

    expect(new TextDecoder().decode(audio)).toBe("RIFF");
    expect(metadata).toMatchObject({ provider: "mureka", modelId: "mureka-8", outputFormat: "audio/wav" });
    expect(urls(fetch)).toEqual([
      "https://api.mureka.ai/v1/files/upload",
      "https://api.mureka.ai/v1/track/generate",
      "https://api.mureka.ai/v1/song/query/1436211",
      "https://cdn.mureka.ai/1.wav",
    ]);
    const form = fetch.mock.calls[0]![1].body as FormData;
    expect(form.get("purpose")).toBe("audio");
    expect(form.get("file")).toMatchObject({ name: "mix.m4a", type: "audio/mp4", size: 2 });
    expect(JSON.parse(String(fetch.mock.calls[1]![1].body))).toEqual({
      upload_audio_id: "file-1",
      generate_type: "Bass",
      prompt: "a warm bassline, 96 BPM",
    });
    expect(onCharge).toHaveBeenCalledOnce();
  });

  it("is free when the upload fails", async () => {
    const { part, onCharge } = addPart([refusal(400, "Bad file")]);
    await expect(part).rejects.toThrow("Bad file");
    expect(onCharge).not.toHaveBeenCalled();
  });

  it.each([
    ["the download fails", [json(TASK), json(done()), new Response("", { status: 404 })], true],
    ["the server fails on the request", [refusal(500, "Server error")], true],
    ["the credit has run out", [refusal(429, "You exceeded your current quota")], false],
    ["Mureka gives up", [json(TASK), json({ status: "failed" })], false],
  ])("says whether it may be charged when %s", async (_, replies, mayBeCharged) => {
    const error = await addPart([json({ id: "file-1" }), ...replies]).part.catch((reason: unknown) => reason);
    expect((error as MusicGenerationError).mayBeCharged ?? false).toBe(mayBeCharged);
  });

  it("may be charged when time runs out before Mureka answers the request", async () => {
    const deadline = new AbortController();
    vi.spyOn(AbortSignal, "timeout").mockReturnValueOnce(deadline.signal);
    const { part, fetch } = addPart([]);
    fetch.mockResolvedValueOnce(json({ id: "file-1" })).mockImplementationOnce(async () => {
      deadline.abort();
      throw deadline.signal.reason;
    });
    await expect(part).rejects.toMatchObject({
      message: expect.stringContaining("longer than 15 minutes"),
      mayBeCharged: true,
    });
  });

  it("is not asked for when Mureka has no such part", async () => {
    const { part, fetch } = addPart([], { part: "choir" });
    await expect(part).rejects.toThrow("Nothing was generated");
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each([
    ["Drums", "Drums"],
    ["hi-hats", "Drums"],
    ["bass drum", "Drums"],
    ["Shaker", "Percussion"],
    ["808", "Bass"],
    ["bass trombone", "Brass"],
    ["bass guitar", "Bass"],
    ["Rhodes", "Keyboard"],
    ["warm pad", "Synth"],
    ["cello", "Strings"],
    ["lead vocal", null],
  ])("knows that %s is %s", (name, type) => expect(murekaPartType(name)).toBe(type));
});
