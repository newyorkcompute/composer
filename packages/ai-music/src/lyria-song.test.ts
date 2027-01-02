import { beforeEach, describe, expect, it, vi } from "vitest";

import { MusicCancelledError } from "./errors";
import {
  addLyriaPart,
  extendLyriaSong,
  followLyriaReference,
  LyriaUploadNeededError,
  replaceLyriaSection,
  type LyriaExtendInput,
  type LyriaPartInput,
} from "./lyria-song";

const requestId = "00000000-0000-4000-8000-000000000001";
const fetchImpl = vi.fn();
const deps = { apiKey: "key", fetch: fetchImpl };

const reply = (audio: string, id?: string, text?: string) =>
  Response.json({
    id,
    output_audio: { data: Buffer.from(audio).toString("base64") },
    output_text: text,
  });
const refusal = (status: number, code?: string) =>
  Response.json({ error: { code } }, { status });

type Sent = { input: string | [{ text: string }, unknown]; previous_interaction_id?: string };

/** The requests so far, with their prompt and whether they uploaded audio. */
const sent = () =>
  fetchImpl.mock.calls.map(([, init]) => {
    const { input, previous_interaction_id } = JSON.parse(init.body) as Sent;
    return typeof input === "string"
      ? { prompt: input, uploaded: false, continues: previous_interaction_id }
      : { prompt: input[0].text, uploaded: true, continues: previous_interaction_id };
  });

beforeEach(() => {
  fetchImpl.mockReset();
});

describe("changing a song", () => {
  const readAudio = vi.fn(async () => ({
    bytes: new Uint8Array([9]),
    mimeType: "audio/wav" as const,
  }));
  const replace = (song: { songId?: string; readAudio?: typeof readAudio }) =>
    replaceLyriaSection(
      {
        requestId,
        song,
        musicLengthMs: 90_000,
        rangeMs: { startMs: 40_000, endMs: 55_000 },
        prompt: "Guitar solo",
      },
      deps,
    );

  beforeEach(() => {
    readAudio.mockClear();
  });

  it("continues Lyria's own version without uploading audio", async () => {
    fetchImpl.mockResolvedValueOnce(reply("new", "song-2"));
    const { metadata } = await replace({ songId: "song-1", readAudio });
    expect(metadata.providerSongId).toBe("song-2");
    expect(sent()).toEqual([
      {
        prompt: expect.stringMatching(/^Guitar solo\nBetween 0:39 and 0:56, replace/),
        uploaded: false,
        continues: "song-1",
      },
    ]);
    expect(readAudio).not.toHaveBeenCalled();
  });

  it("uploads the audio when the session has expired", async () => {
    fetchImpl.mockResolvedValueOnce(refusal(403)).mockResolvedValueOnce(reply("new"));
    await replace({ songId: "song-1", readAudio });
    expect(sent()[1]).toMatchObject({ uploaded: true, continues: undefined });
  });

  it("does not upload after a blocked request", async () => {
    fetchImpl.mockImplementation(async () => refusal(400, "recitation"));
    await expect(replace({ songId: "song-1", readAudio })).rejects.toThrow("copyright filter");
    expect(sent()).toMatchObject([
      { uploaded: false, continues: "song-1" },
      { uploaded: false, continues: "song-1" },
    ]);
  });

  it("says when it needs audio that it was not given", async () => {
    await expect(replace({})).rejects.toEqual(new LyriaUploadNeededError(false));
    expect(fetchImpl).not.toHaveBeenCalled();

    fetchImpl.mockResolvedValueOnce(refusal(404));
    await expect(replace({ songId: "song-1" })).rejects.toMatchObject({ sessionExpired: true });
  });

  it.each<[Partial<LyriaExtendInput>, string]>([
    [{}, "Extend the song by 16 seconds with this, carrying straight on from 1:30"],
    [{ place: "start", atMs: 0 }, "Add this as an intro of 16 seconds before 0:00"],
    [{ place: "middle", atMs: 32_000 }, "Insert this as a new 16-second section at 0:32"],
    // Only part of the song is in use, so Lyria's version has more music there.
    [{ atMs: 40_000 }, "Insert this as a new 16-second section at 0:40"],
    [{ place: "start", atMs: 20_000 }, "Insert this as a new 16-second section at 0:20"],
  ])("makes a song longer: %o", async (overrides, instruction) => {
    fetchImpl.mockResolvedValueOnce(reply("longer"));
    await extendLyriaSong(
      {
        requestId,
        song: { songId: "song-1" },
        songMs: 91_000,
        addedMs: 15_360,
        place: "end",
        atMs: 90_000,
        prompt: "a final chorus",
        ...overrides,
      },
      deps,
    );
    const [request] = sent();
    expect(request!.prompt).toMatch(/^a final chorus\n/);
    expect(request!.prompt).toContain(instruction);
    expect(request!.continues).toBe("song-1");
  });
});

it("follows a reference, and asks for no less than Lyria writes", async () => {
  fetchImpl.mockResolvedValueOnce(reply("new"));
  await followLyriaReference(
    {
      requestId,
      prompt: "Match this groove",
      musicLengthMs: 8_000,
      reference: { bytes: new Uint8Array([7]), mimeType: "audio/wav" },
      rangeMs: { startMs: 0, endMs: 8_000 },
    },
    deps,
  );
  const [request] = sent();
  expect(request!.uploaded).toBe(true);
  expect(request!.prompt).toContain("between 0:00 and 0:08");
  expect(request!.prompt).toContain("45-second");
  expect(request!.prompt).toContain("Instrumental only");
});

describe("adding a part", () => {
  const add = (overrides: Partial<LyriaPartInput> = {}) =>
    addLyriaPart(
      {
        requestId,
        description: "a warm analog bassline",
        part: "synth bass",
        otherParts: "the drums and the plucked synth",
        mix: { bytes: new Uint8Array([1, 2, 3]), mimeType: "audio/wav" },
        durationMs: 16_000,
        tempoBpm: 123,
        ...overrides,
      },
      deps,
    );

  it("adds the part to the mix, then asks for it on its own", async () => {
    fetchImpl
      .mockResolvedValueOnce(reply("mix", "arrangement"))
      .mockResolvedValueOnce(reply("bass", "solo"));

    const result = await add();

    expect(Buffer.from(result.arrangement).toString()).toBe("mix");
    expect(Buffer.from(result.part!).toString()).toBe("bass");
    const [first, solo] = sent();
    expect(first!.uploaded).toBe(true);
    expect(first!.prompt).toContain(
      "add one new part: a warm analog bassline. 123 BPM, in the key of the recording.",
    );
    expect(first!.prompt).toContain("Instrumental only");
    expect(solo).toMatchObject({ uploaded: false, continues: "arrangement" });
    expect(solo!.prompt).toContain("solo stem of only the synth bass");
  });

  it("sings the given lyrics, and keeps the words that only the first step returns", async () => {
    fetchImpl
      .mockResolvedValueOnce(reply("mix", "arrangement", "## Verse\n\nFalling slow"))
      .mockResolvedValueOnce(reply("voice", "solo"));

    const { metadata } = await add({ part: "lead vocal", voice: { lyrics: "Paper boats" } });

    expect(metadata).toMatchObject({ providerSongId: "solo", lyrics: "[Verse]\nFalling slow" });
    const [first, solo] = sent();
    expect(first!.prompt).toContain("Add no other instruments.");
    expect(first!.prompt).not.toContain("Instrumental only");
    expect(first!.prompt).toMatch(/Lyrics:\nPaper boats$/);
    expect(solo!.prompt).toContain("exactly as it was sung, same notes, words");
  });

  it("lets Lyria write the words when there are none", async () => {
    fetchImpl
      .mockResolvedValueOnce(reply("mix", "arrangement"))
      .mockResolvedValueOnce(reply("voice"));
    await add({ part: "lead vocal", voice: {} });
    expect(sent()[0]!.prompt).not.toMatch(/Lyrics:|Instrumental only/);
  });

  it("asks for something original when the copyright filter blocks the new part", async () => {
    fetchImpl
      .mockResolvedValueOnce(refusal(400, "recitation"))
      .mockResolvedValueOnce(reply("mix", "arrangement"))
      .mockResolvedValueOnce(reply("bass"));
    expect(Buffer.from((await add()).part!).toString()).toBe("bass");
    const [blocked, again, solo] = sent();
    expect(blocked!.prompt).not.toContain("original");
    expect(again).toMatchObject({ uploaded: true });
    expect(again!.prompt).toContain("a warm analog bassline");
    expect(again!.prompt).toContain("Make everything you add original");
    expect(solo).toMatchObject({ continues: "arrangement" });
  });

  it("gives up after two copyright blocks in a row", async () => {
    fetchImpl.mockImplementation(async () => refusal(400, "recitation"));
    await expect(add()).rejects.toThrow("copyright filter");
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("rewords the second request once after a copyright block", async () => {
    fetchImpl
      .mockResolvedValueOnce(reply("mix", "arrangement"))
      .mockResolvedValueOnce(refusal(400, "recitation"))
      .mockResolvedValueOnce(reply("bass"));
    expect(Buffer.from((await add()).part!).toString()).toBe("bass");
    expect(sent()[2]!.prompt).toMatch(/^Remove the drums/);
  });

  it.each([
    ["is blocked", () => fetchImpl.mockResolvedValueOnce(refusal(400, "safety"))],
    ["loses its connection", () => fetchImpl.mockRejectedValueOnce(new TypeError("fetch failed"))],
  ])("says what happened when the second request %s", async (_, fail) => {
    fetchImpl.mockResolvedValueOnce(reply("mix", "arrangement"));
    fail();
    await expect(add()).rejects.toThrow(/nothing was added.*may still be billed/);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("returns the arrangement alone when Google refuses the solo and the caller can split it", async () => {
    fetchImpl
      .mockResolvedValueOnce(reply("mix", "arrangement"))
      .mockImplementation(async () => refusal(400, "recitation"));
    const result = await add({ canSplit: true });
    expect(Buffer.from(result.arrangement).toString()).toBe("mix");
    expect(result.part).toBeUndefined();
    expect(fetchImpl).toHaveBeenCalledTimes(3);
  });

  it("returns the arrangement after an outage too, because it is paid for", async () => {
    fetchImpl
      .mockResolvedValueOnce(reply("mix", "arrangement"))
      .mockImplementation(async () => refusal(503));
    expect(Buffer.from((await add({ canSplit: true })).arrangement).toString()).toBe("mix");
  });

  it("still fails when the solo got no answer, because that may be billed", async () => {
    fetchImpl
      .mockResolvedValueOnce(reply("mix", "arrangement"))
      .mockRejectedValueOnce(new TypeError("fetch failed"));
    await expect(add({ canSplit: true })).rejects.toThrow(/nothing was added/);
  });

  it.each([
    ["a block", () => refusal(400, "recitation"), { refused: true, code: "recitation" }],
    ["an outage", () => refusal(503), { refused: false, code: "503" }],
  ])("tells %s from other failures, in either request", async (_, answer, failure) => {
    fetchImpl.mockImplementation(async () => answer());
    await expect(add()).rejects.toMatchObject(failure);
    fetchImpl.mockResolvedValueOnce(reply("mix", "arrangement"));
    await expect(add()).rejects.toMatchObject(failure);
  });

  it("stops when Lyria returns no session to separate the part from", async () => {
    fetchImpl.mockResolvedValueOnce(reply("mix"));
    await expect(add()).rejects.toThrow("did not return a session");
    expect(fetchImpl).toHaveBeenCalledOnce();
  });

  it("makes no second paid request once it is cancelled", async () => {
    const controller = new AbortController();
    fetchImpl.mockImplementationOnce(async () => {
      controller.abort();
      return reply("mix", "arrangement");
    });
    await expect(
      addLyriaPart(
        {
          requestId,
          description: "a bassline",
          part: "bass",
          otherParts: "the drums",
          mix: { bytes: new Uint8Array([1]), mimeType: "audio/wav" },
          durationMs: 16_000,
          tempoBpm: 123,
        },
        { ...deps, signal: controller.signal },
      ),
    ).rejects.toBeInstanceOf(MusicCancelledError);
    expect(fetchImpl).toHaveBeenCalledOnce();
  });
});
