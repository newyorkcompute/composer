import { describe, expect, it, vi } from "vitest";

import { MusicGenerationError } from "@composer/ai-music/errors";
import { LyriaUploadNeededError } from "@composer/ai-music/lyria-song";

import { CloudClient } from "./cloud-client";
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
    expect(failure).toEqual(new MusicGenerationError("Wait until noon."));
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
