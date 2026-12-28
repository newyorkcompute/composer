import { describe, expect, it, vi } from "vitest";

import { generateAceMusic } from "./ace-music";
import { MusicCancelledError } from "./errors";

const REQUEST_ID = "00000000-0000-4000-8000-000000000001";
const FLAC_URL = "https://api.acemusic.ai/v1/dl/flac";
const MP3_URL = "https://api.acemusic.ai/v1/dl/mp3";
const TASK = { task_id: "t_1", status: "queued" };
const DONE = {
  status: "succeeded",
  error: null,
  result: { songs: [{ audio_url: MP3_URL, wav_url: null, flac_url: FLAC_URL }], warnings: [] },
};
const json = (body: unknown, status = 200) => Response.json(body, { status });
const refusal = (status: number, error: object) => json({ error }, status);

type Reply = Response | Error;

/** Runs one song against prepared replies: the submission, the polls and the download, in order. */
function makeSong(
  replies: Reply[],
  input: Partial<Parameters<typeof generateAceMusic>[0]> = {},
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
  const song = generateAceMusic(
    { requestId: REQUEST_ID, prompt: "90s R&B", musicLengthMs: 120_000, ...input },
    { apiKey: "ace-key", fetch: fetch as never, wait, onCharge, signal },
  );
  return { song, fetch, wait, onCharge };
}

const sentParams = (fetch: ReturnType<typeof makeSong>["fetch"]) =>
  JSON.parse(String(fetch.mock.calls[0]![1].body)).params;

describe("a song from ACE Music", () => {
  it("is asked for, waited for and downloaded", async () => {
    const lyrics = "[Verse]\nCity lights are low";
    const { song, fetch, onCharge } = makeSong(
      [json(TASK, 202), json({ status: "running", result: null }), json(DONE), new Response("fLaC")],
      { lyrics },
    );
    const { audio, metadata } = await song;

    expect(new TextDecoder().decode(audio)).toBe("fLaC");
    expect(metadata).toMatchObject({
      provider: "acemusic",
      aceMusicOutputFormat: "audio/flac",
      providerRequestId: "t_1",
      lyrics,
    });
    expect(sentParams(fetch)).toEqual({
      model: "acemusic1.1-preview",
      caption: "90s R&B",
      lyrics,
      duration_sec: 120,
      formats: ["flac"],
    });
    expect(fetch.mock.calls[0]![1].headers).toMatchObject({ "Idempotency-Key": REQUEST_ID });
    expect(onCharge).toHaveBeenCalledOnce();
  });

  it("is built around a score", async () => {
    const { song, fetch } = makeSong([json(TASK), json(DONE), new Response("fLaC")], {
      score: "X:1",
    });
    await song;
    expect(sentParams(fetch)).toMatchObject({ abc: "X:1" });
  });

  it("keeps the key away from the download link", async () => {
    const { song, fetch } = makeSong([json(TASK), json(DONE), new Response("fLaC")]);
    await song;
    const authorization = fetch.mock.calls.map(
      ([, { headers }]) => (headers as Record<string, string>).Authorization,
    );
    expect(authorization).toEqual(["Bearer ace-key", "Bearer ace-key", undefined]);
  });

  it("is an MP3 when there is no FLAC", async () => {
    const mp3Only = { ...DONE, result: { songs: [{ audio_url: MP3_URL, flac_url: null }] } };
    const { song, fetch } = makeSong([json(TASK), json(mp3Only), new Response("ID3")]);
    expect((await song).metadata.aceMusicOutputFormat).toBe("audio/mpeg");
    expect(fetch.mock.lastCall![0]).toBe(MP3_URL);
  });

  it.each([
    [4_000, 30],
    [61_200, 62],
    [600_000, 360],
  ])("of %i ms is asked for as %i seconds", async (musicLengthMs, seconds) => {
    const { song, fetch } = makeSong([json(TASK), json(DONE), new Response("fLaC")], {
      musicLengthMs,
    });
    await song;
    expect(sentParams(fetch)).toMatchObject({ duration_sec: seconds, instrumental: true });
  });

  it("stays instrumental when that is asked for, also with words", async () => {
    const { song, fetch } = makeSong([json(TASK), json(DONE), new Response("fLaC")], {
      forceInstrumental: true,
      lyrics: "City lights are low",
    });
    expect((await song).metadata.lyrics).toBeUndefined();
    expect(sentParams(fetch)).toMatchObject({ instrumental: true });
    expect(sentParams(fetch)).not.toHaveProperty("lyrics");
  });

  it("with vocals but no words is refused before anything is sent", async () => {
    const { song, fetch } = makeSong([], { forceInstrumental: false });
    await expect(song).rejects.toThrow("only sings words that it is given");
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe("when ACE Music is busy or out of reach", () => {
  it("waits for its turn, however often it is told to", async () => {
    const busy = () => refusal(429, { type: "rate_limited", message: "Busy", retry_after_sec: 20 });
    const { song, wait } = makeSong([
      ...Array.from({ length: 8 }, busy),
      json(TASK),
      json(DONE),
      new Response("fLaC"),
    ]);
    await song;
    expect(wait.mock.calls[0]![0]).toBe(20_000);
  });

  it("sends the same request again after a lost connection, with the same key", async () => {
    const { song, fetch } = makeSong([
      new TypeError("fetch failed"),
      refusal(502, { type: "upstream_error" }),
      json(TASK),
      json(DONE),
      new Response("fLaC"),
    ]);
    await song;
    expect(fetch.mock.calls[2]![1].body).toBe(fetch.mock.calls[0]![1].body);
    expect(fetch.mock.calls[2]![1].headers).toMatchObject({ "Idempotency-Key": REQUEST_ID });
  });

  it("downloads a finished song again when the connection drops halfway", async () => {
    const cutOff = new Response(
      new ReadableStream({ start: (stream) => stream.error(new TypeError("terminated")) }),
    );
    const { song } = makeSong([json(TASK), json(DONE), cutOff, new Response("fLaC")]);
    expect(new TextDecoder().decode((await song).audio)).toBe("fLaC");
  });

  it("explains an answer that it can't read", async () => {
    const { song } = makeSong([json({ id: "t_1" })]);
    await expect(song).rejects.toThrow("could not read ACE Music's answer");
  });

  it("gives up after five failures", async () => {
    const { song, fetch, onCharge } = makeSong(
      Array.from({ length: 5 }, () => new TypeError("fetch failed")),
    );
    await expect(song).rejects.toThrow("Could not reach ACE Music");
    expect(fetch).toHaveBeenCalledTimes(5);
    expect(onCharge).not.toHaveBeenCalled();
  });
});

describe("what a failed song says and costs", () => {
  it.each([
    [401, { type: "unauthorized" }, "did not accept the API key"],
    [402, { type: "insufficient_credit" }, "run out of API credit"],
    [403, { type: "forbidden", code: "key_revoked" }, "key was turned off"],
    [403, { type: "forbidden", code: "model_not_enabled" }, "Turn the model on"],
    [400, { type: "invalid_request", message: "Bad caption" }, "Bad caption"],
  ])("explains %i %o", async (status, error, text) => {
    const { song, fetch, onCharge } = makeSong([refusal(status, error)]);
    await expect(song).rejects.toThrow(text);
    expect(fetch).toHaveBeenCalledOnce();
    expect(onCharge).not.toHaveBeenCalled();
  });

  it("is free when ACE Music fails to make it", async () => {
    const failed = { status: "failed", error: { type: "upstream_error", message: "Try again." } };
    const { song, onCharge } = makeSong([json(TASK), json(failed)]);
    await expect(song).rejects.toThrow("did not charge for it. Try again.");
    expect(onCharge).not.toHaveBeenCalled();
  });

  it("is charged when it was accepted but the answer never came through whole", async () => {
    const cutOff = () =>
      new Response(
        new ReadableStream({ start: (stream) => stream.error(new TypeError("terminated")) }),
        { status: 202 },
      );
    const { song, onCharge } = makeSong(Array.from({ length: 5 }, cutOff));
    await expect(song).rejects.toThrow("Could not reach ACE Music");
    expect(onCharge).toHaveBeenCalledOnce();
  });

  it("is free when it never got through", async () => {
    const { song, onCharge } = makeSong(Array.from({ length: 5 }, () => new TypeError("offline")));
    await expect(song).rejects.toThrow("Could not reach ACE Music");
    expect(onCharge).not.toHaveBeenCalled();
  });

  it("is charged when the user stops it halfway", async () => {
    const controller = new AbortController();
    const { song, wait, onCharge } = makeSong([json(TASK), json(DONE)], {}, controller.signal);
    wait.mockImplementation(async (_ms, signal) => {
      controller.abort();
      signal.throwIfAborted();
    });
    await expect(song).rejects.toThrow(MusicCancelledError);
    expect(onCharge).toHaveBeenCalledOnce();
  });
});
