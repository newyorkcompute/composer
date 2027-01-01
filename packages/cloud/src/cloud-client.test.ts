import { describe, expect, it, vi } from "vitest";

const pauses = vi.hoisted((): number[] => []);
vi.mock("node:timers/promises", () => ({ setTimeout: async (ms: number) => void pauses.push(ms) }));

import { MusicCancelledError, MusicGenerationError } from "@composer/ai-music/errors";
import { LyriaUploadNeededError } from "@composer/ai-music/lyria-song";

import { CloudClient } from "./cloud-client";
import type { PublishSongRequest } from "./songs-contract";
import { toCredits } from "./credits";
import { MAX_MUSIC_UPLOAD_BYTES } from "./music-contract";

const requestId = "6f1f0d3e-7a53-4b8e-9a55-0d8c3f1f7f10";

function clientFor(answer: () => Promise<Response>, token: string | null = "token") {
  const send = vi.fn<typeof fetch>(answer);
  return {
    send,
    client: new CloudClient({
      baseUrl: "https://composer.test",
      getAccessToken: async () => token,
      fetch: send,
    }),
  };
}

const refusal = async () =>
  Response.json({ reason: "a_new_reason", message: "Wait until noon." }, { status: 429 });
const publishable: PublishSongRequest = {
  artistName: "Mara Voss",
  title: "Easy Now",
  description: "",
  lyrics: "",
  genre: "",
  cover: "easy-now",
  seconds: 61,
  loudness: [100],
  aiCompanies: [],
  isListed: true,
  hasRights: true,
};
const song = { requestId, prompt: "Jazz", musicLengthMs: 60_000 };

describe("CloudClient", () => {
  it("sends the token and reads the balance", async () => {
    const balance = {
      totalMicros: 1_239_999,
      trialMicros: 0,
      planMicros: 1_239_999,
      topUpMicros: 0,
      planEndsAt: "2027-01-26T00:00:00Z",
    };
    const { client, send } = clientFor(async () => Response.json(balance));
    expect(await client.getCredits()).toEqual(balance);
    const [url, init] = send.mock.calls[0];
    expect(String(url)).toBe("https://composer.test/api/ai/credits");
    expect(new Headers(init?.headers).get("authorization")).toBe("Bearer token");
  });

  it("publishes a song in three steps, and keeps the token from where the file goes", async () => {
    const answers = [
      Response.json({ id: "abc", uploadUrl: "https://files.test/upload" }, { status: 201 }),
      new Response(),
      Response.json({ url: "https://composer.test/songs/abc" }),
    ];
    const { client, send } = clientFor(async () => answers.shift()!);
    expect(await client.publishSong(publishable, new Uint8Array([1, 2]))).toEqual({
      url: "https://composer.test/songs/abc",
    });
    expect(send.mock.calls.map(([url]) => String(url))).toEqual([
      "https://composer.test/api/songs",
      "https://files.test/upload",
      "https://composer.test/api/songs/abc",
    ]);
    expect(new Headers(send.mock.calls[1]![1]?.headers).has("authorization")).toBe(false);
  });

  it("asks for the same song again when the last answer is lost", async () => {
    vi.useFakeTimers();
    const answers = [
      async () => Response.json({ id: "abc", uploadUrl: "https://files.test/upload" }, { status: 201 }),
      async () => new Response(),
      async () => Promise.reject(new TypeError("fetch failed")),
      async () => Response.json({ url: "https://composer.test/songs/abc" }),
    ];
    const { client, send } = clientFor(async () => answers.shift()!());
    const published = client.publishSong(publishable, new Uint8Array([1]));
    await vi.runAllTimersAsync();
    vi.useRealTimers();
    expect(await published).toEqual({ url: "https://composer.test/songs/abc" });
    expect(send.mock.calls.slice(2).map(([url]) => String(url))).toEqual(
      Array(2).fill("https://composer.test/api/songs/abc"),
    );
  });

  it("doesn't publish a song whose file didn't arrive", async () => {
    const answers = [
      Response.json({ id: "abc", uploadUrl: "https://files.test/upload" }, { status: 201 }),
      new Response(null, { status: 500 }),
    ];
    const { client, send } = clientFor(async () => answers.shift()!);
    await expect(client.publishSong(publishable, new Uint8Array([1]))).rejects.toThrow("The upload didn't finish.");
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("asks nothing of the server when nobody is signed in", async () => {
    const { client, send } = clientFor(refusal, null);
    await expect(client.getCredits()).rejects.toMatchObject({ reason: "signed_out" });
    expect(send).not.toHaveBeenCalled();
  });

  it("shows the server's own words, also for a reason it doesn't know", async () => {
    const { client } = clientFor(refusal);
    await expect(client.getCredits()).rejects.toMatchObject({
      reason: "a_new_reason",
      message: "Wait until noon.",
    });
    const failure = await client.lyria().generate(song).catch((error: unknown) => error);
    expect(failure).toEqual(new MusicGenerationError("Wait until noon.", { needsAccountPage: false }));
  });

  it("says that music needs the account page when the credits are used up", async () => {
    const { client } = clientFor(async () =>
      Response.json({ reason: "no_credits", message: "Add credits." }, { status: 402 }),
    );
    await expect(client.lyria().generate(song)).rejects.toMatchObject({
      message: "Add credits.",
      needsAccountPage: true,
    });
  });

  it("sends speech with the names in the song, and says what to do if it is too long", async () => {
    const { client, send } = clientFor(async () => Response.json({ text: "Mute the lead." }));
    const speech = { wav: new Uint8Array([1, 2]), names: ["Lead"] };
    expect(await client.transcribe(speech)).toBe("Mute the lead.");
    const form = send.mock.calls[0][1]?.body as FormData;
    expect((form.get("audio") as File).size).toBe(2);
    expect(form.get("names")).toBe('["Lead"]');

    // Vercel's own answer, which our server never sees.
    send.mockResolvedValue(new Response("FUNCTION_PAYLOAD_TOO_LARGE", { status: 413 }));
    await expect(client.transcribe(speech)).rejects.toThrow(/under two minutes/);
  });

  it.each([
    ["is offline", async () => Promise.reject(new TypeError("fetch failed")), /internet connection/],
    ["gets an error page", async () => new Response("<html>", { status: 502 }), /has a problem/],
  ])("explains when it %s", async (_what, answer, message) => {
    await expect(clientFor(answer).client.getCredits()).rejects.toThrow(message);
  });

  it("explains when it can't renew the sign-in", async () => {
    const client = new CloudClient({
      baseUrl: "https://composer.test",
      getAccessToken: () => Promise.reject(new TypeError("fetch failed")),
    });
    await expect(client.getCredits()).rejects.toMatchObject({ reason: "unreachable" });
  });

  it("asks before it uploads, and refuses audio that is too large to send", async () => {
    const { client, send } = clientFor(refusal);
    const edit = { requestId, musicLengthMs: 60_000, rangeMs: { startMs: 0, endMs: 5_000 }, prompt: "" };
    await expect(client.lyria().replaceSection({ ...edit, song: {} })).rejects.toBeInstanceOf(
      LyriaUploadNeededError,
    );
    const bytes = new Uint8Array(MAX_MUSIC_UPLOAD_BYTES + 1);
    await expect(
      client.lyria().replaceSection({
        ...edit,
        song: { readAudio: async () => ({ bytes, mimeType: "audio/wav" }) },
      }),
    ).rejects.toThrow(/too long to send/);
    expect(send).not.toHaveBeenCalled();
  });
});

describe("CloudClient music whose connection was lost", () => {
  const lost = async () => {
    throw Object.assign(new Error("read ECONNRESET"), { code: "ECONNRESET" });
  };
  const offline = async () => {
    throw Object.assign(new Error("no network"), { code: "ENOTFOUND" });
  };
  const failed = async () =>
    new Response(`\n${JSON.stringify({ outcome: "failed", message: "Google blocked it." })}\n`);
  const methods = (send: { mock: { calls: Parameters<typeof fetch>[] } }) =>
    send.mock.calls.map(([, init]) => init?.method ?? "GET");

  it("asks for the reply again, also while offline or when that is cut short", async () => {
    pauses.length = 0;
    const { client, send } = clientFor(failed);
    send
      .mockImplementationOnce(lost)
      .mockImplementationOnce(offline)
      .mockImplementationOnce(async () => new Response("\n\n"));
    await expect(client.lyria().generate(song)).rejects.toThrow("Google blocked it.");
    expect(methods(send)).toEqual(["POST", "GET", "GET", "GET"]);
    expect(String(send.mock.calls[1][0])).toBe(`https://composer.test/api/ai/music?requestId=${requestId}`);
    expect(pauses).toEqual([2_000, 5_000, 15_000]);
  });

  it("says that it may be billed when our server doesn't have it either, and pays for nothing new", async () => {
    const { client, send } = clientFor(refusal);
    send.mockImplementationOnce(lost);
    await expect(client.lyria().generate(song)).rejects.toThrow(/may still be billed/);
    expect(methods(send)).toEqual(["POST", "GET"]);
  });

  it("asks for nothing when the request never left", async () => {
    const { client, send } = clientFor(offline);
    await expect(client.lyria().generate(song)).rejects.toThrow(/internet connection/);
    expect(send).toHaveBeenCalledOnce();
  });

  it("tells our server when someone presses Stop, and again if that fails", async () => {
    const stop = new AbortController();
    const { client, send } = clientFor(async () => new Response(null, { status: 204 }));
    send.mockImplementationOnce(async () => {
      stop.abort();
      throw stop.signal.reason;
    });
    send.mockImplementationOnce(refusal);
    await expect(client.lyria(stop.signal).generate(song)).rejects.toThrow(MusicCancelledError);
    await vi.waitFor(() => expect(methods(send)).toEqual(["POST", "DELETE", "DELETE"]));
    await Promise.resolve();
    expect(send).toHaveBeenCalledTimes(3);
  });
});

describe("CloudClient chat", () => {
  const request = {
    step: { messages: [], tools: [] },
    model: { providerId: "openai", modelId: "a-model", effort: null },
  } as unknown as Parameters<CloudClient["streamChat"]>[0];
  const chatClient = (body: string | null) => {
    const onPaid = vi.fn();
    const client = new CloudClient({
      baseUrl: "https://composer.test",
      getAccessToken: async () => "token",
      onPaid,
      fetch: async () => new Response(body),
    });
    return { client, onPaid };
  };

  it("passes the answer on in pieces, and says when it has been paid for", async () => {
    const chunks = [
      { type: "text-start", id: "1" },
      { type: "text-delta", id: "1", delta: "Hello" },
      { type: "text-end", id: "1" },
    ];
    const { client, onPaid } = chatClient(
      chunks.map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`).join(""),
    );
    const answer = await client.streamChat(request);
    expect(onPaid).not.toHaveBeenCalled();
    const received = [];
    for await (const chunk of answer) received.push(chunk);
    expect(received).toEqual(chunks);
    expect(onPaid).toHaveBeenCalledOnce();
  });

  it("fails on an answer it can't read, or none at all", async () => {
    const garbled = await chatClient('data: {"type":"nonsense"}\n\n').client.streamChat(request);
    await expect(garbled.getReader().read()).rejects.toThrow();
    await expect(chatClient(null).client.streamChat(request)).rejects.toMatchObject({
      reason: "server_error",
    });
  });
});

describe("toCredits", () => {
  it("never shows a credit that can't be spent", () => {
    expect([1_239_999, 9_999, 0, -20_000].map(toCredits)).toEqual([123, 0, 0, 0]);
  });
});
