import { inspect } from "node:util";

import { APICallError, readUIMessageStream, simulateReadableStream, type UIMessage, type UIMessageChunk } from "ai";
import { MockLanguageModelV4, MockTranscriptionModelV4 } from "ai/test";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { LyriaUploadNeededError } from "@composer/ai-music/lyria-song";
import { SAMPLE_CONTEXT } from "@composer/assistant/sample-context.test-helpers";
import type { CloudChatRequest } from "@composer/cloud/chat-contract";
import { CloudClient } from "@composer/cloud/cloud-client";

import { GET as getCredits } from "../../app/api/ai/credits/route";
import { answerChat } from "./chat";
import { transcribeSpeech } from "./dictation";
import { makeMusic, musicAgain, stopMusic } from "./music";
import { answer } from "./refusal";
import { TestLedger } from "./test-server.test-helpers";

type StreamResult = Awaited<ReturnType<MockLanguageModelV4["doStream"]>>;
type ModelStreamPart = StreamResult["stream"] extends ReadableStream<infer Part> ? Part : never;

const CREDIT = 10_000;

let ledger: TestLedger;
const background: Promise<unknown>[] = [];

vi.mock("node:timers/promises", () => ({ setTimeout: async () => undefined }));
vi.mock("next/server", () => ({
  after: (work: () => Promise<unknown>) => void background.push(work()),
}));
vi.mock("../account", () => ({
  // The token is the account's id.
  accountOfRequest: async (request: Request) => {
    const id = request.headers.get("authorization")?.replace("Bearer ", "");
    return id ? { id, email: "ana@example.com" } : null;
  },
}));
vi.mock("../supabase/clients", () => ({
  callDatabase: (name: string, params: Record<string, unknown>) => ledger.call(name, params),
}));

/** Stands in for the AI Gateway. */
let model: MockLanguageModelV4;
let askedModels: string[];
/** Stands in for OpenAI's speech model at the AI Gateway. */
const hear = vi.fn<MockTranscriptionModelV4["doGenerate"]>();
/** Stands in for Google. */
const google = vi.fn<typeof fetch>();
/** Stands in for ElevenLabs at the AI Gateway. */
const elevenLabs = vi.fn<typeof fetch>();
/** Stands in for Resend. */
const email = vi.fn<typeof fetch>();
let ana: string;
let signedInAs: string | null;
let requestId: string;
/** The app loses the connection to our server right after it asked. */
let loseNextReply = false;
let stopped: boolean;

async function orLost(response: Promise<Response>, signal?: AbortSignal): Promise<Response> {
  const answered = await response;
  if (!loseNextReply) {
    // Like a real connection, it closes when the app gives up.
    return new Response(answered.body?.pipeThrough(new TransformStream(), { signal }), answered);
  }
  loseNextReply = false;
  await answered.body?.cancel();
  throw Object.assign(new Error("read ECONNRESET"), { code: "ECONNRESET" });
}

const sendMusic: typeof fetch = (url, init) =>
  String(url).startsWith("https://ai-gateway.vercel.sh/") ? elevenLabs(url, init) : google(url, init);

const composer = new CloudClient({
  baseUrl: "https://composer.test",
  getAccessToken: async () => signedInAs,
  fetch: async (url, init) => {
    const request = new Request(url as URL, { ...init, headers: new Headers(init?.headers) });
    request.headers.set("x-real-ip", "203.0.113.7");
    switch (new URL(request.url).pathname) {
      case "/api/ai/credits":
        return getCredits(request);
      case "/api/ai/dictation":
        return answer(() => transcribeSpeech(request, () => new MockTranscriptionModelV4({ doGenerate: hear })));
      case "/api/ai/music":
        if (request.method === "GET") return answer(() => musicAgain(request));
        if (request.method === "DELETE") {
          return answer(() => stopMusic(request)).finally(() => {
            stopped = true;
          });
        }
        return orLost(answer(() => makeMusic(request, sendMusic)), init?.signal ?? undefined);
      default:
        return answer(() =>
          answerChat(request, (id) => {
            askedModels.push(id);
            return model;
          }),
        );
    }
  },
});

function replyWith(...parts: ModelStreamPart[]) {
  return new MockLanguageModelV4({
    doStream: async () => ({ stream: simulateReadableStream({ chunks: parts }) }),
  });
}

const text = (delta: string): ModelStreamPart[] => [
  { type: "text-start", id: "1" },
  { type: "text-delta", id: "1", delta },
  { type: "text-end", id: "1" },
];

const finish = (input: number, output: number, cacheRead = 0): ModelStreamPart => ({
  type: "finish",
  finishReason: { unified: "stop", raw: undefined },
  usage: {
    inputTokens: { total: input, noCache: input - cacheRead, cacheRead, cacheWrite: 0 },
    outputTokens: { total: output, text: output, reasoning: 0 },
  },
});

const message = (role: UIMessage["role"], ...parts: UIMessage["parts"]): UIMessage => ({
  id: role,
  role,
  parts,
});

function chat(changes: Partial<CloudChatRequest["model"]> = {}, messages?: UIMessage[], id: string = crypto.randomUUID()) {
  return composer.streamChat({
    step: {
      requestId: id,
      chatId: "chat-1",
      messages: messages ?? [message("user", { type: "text", text: "Add drums" })],
      context: SAMPLE_CONTEXT,
    },
    model: { providerId: "openai", modelId: "gpt-6.2-sol", effort: "medium", ...changes },
  });
}

async function read(stream: ReadableStream<UIMessageChunk>) {
  const chunks: UIMessageChunk[] = [];
  for await (const chunk of stream) chunks.push(chunk);
  return chunks;
}

const credits = async () => (await composer.getCredits()).totalMicros / CREDIT;

/** Google's answer: a song, or a block that costs us the same. */
const song = (audio: string, id = "song-1") =>
  Response.json({
    id,
    steps: [
      {
        type: "model_output",
        content: [{ type: "audio", mime_type: "audio/wav", data: Buffer.from(audio).toString("base64") }],
      },
    ],
  });

const gatewaySong = (audio: string, words?: unknown) =>
  Response.json({
    audio: Buffer.from(audio).toString("base64"),
    providerMetadata: { elevenlabs: { wordTimestamps: words } },
  });

const decoded = (audio: Uint8Array) => Buffer.from(audio).toString();

beforeAll(async () => {
  ledger = await TestLedger.create();
});
afterAll(() => ledger.db.close());

beforeEach(async () => {
  requestId = crypto.randomUUID();
  loseNextReply = false;
  stopped = false;
  vi.stubEnv("SUPABASE_URL", "https://project.supabase.test");
  vi.stubEnv("SUPABASE_PUBLISHABLE_KEY", "publishable");
  vi.stubEnv("SUPABASE_SECRET_KEY", "secret");
  vi.stubEnv("GEMINI_API_KEY", "google-key");
  vi.stubEnv("RESEND_API_KEY", "resend-key");
  vi.stubEnv("SPENDING_ALERTS_TO", "owner@example.com");
  vi.stubGlobal("fetch", email);
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  email.mockReset().mockImplementation(async () => Response.json({ id: "email-1" }));
  google.mockReset();
  elevenLabs.mockReset().mockImplementation(async () => gatewaySong("jazz"));
  vi.stubEnv("AI_GATEWAY_API_KEY", "gateway-key");
  vi.stubEnv("ELEVENLABS_ON_CREDITS", "on");
  hear.mockReset();
  model = replyWith(...text("Done."), finish(10_000, 1_000));
  askedModels = [];
  ana = await ledger.reset({ credits: 100 });
  signedInAs = ana;
});

describe("chat", () => {
  it("streams the answer and charges what it cost, before the answer ends", async () => {
    const chunks = await read(await chat());
    expect(chunks).toContainEqual(expect.objectContaining({ type: "text-delta", delta: "Done." }));
    // 10,000 tokens in at $2 and 1,000 out at $10 a million: $0.03.
    expect(await credits()).toBe(97);
    expect(askedModels).toEqual(["openai/gpt-6.2-sol"]);
    expect(await ledger.requests()).toMatchObject([
      { kind: "chat", model: "gpt-6.2-sol", status: "done", charged_micros: 3 * CREDIT },
    ]);
  });

  it("writes the instructions itself, and keeps to the company that makes the model", async () => {
    await read(await chat({ providerId: "anthropic", modelId: "claude-opus-5-6" }));
    expect(askedModels).toEqual(["anthropic/claude-opus-5.6"]);
    const [call] = model.doStreamCalls;
    expect(call.prompt[0]).toMatchObject({ role: "system", content: expect.stringContaining("Composer") });
    // Without an hour's storage, which costs more.
    expect(call.prompt[0].providerOptions).toEqual({ anthropic: { cacheControl: { type: "ephemeral" } } });
    expect(call.providerOptions).toMatchObject({
      gateway: { only: ["anthropic"] },
      anthropic: { effort: "medium" },
    });
  });

  it("only lets the answer get as long as the credits reach", async () => {
    ana = await ledger.reset({ credits: 12 });
    signedInAs = ana;
    await read(await chat());
    const { maxOutputTokens } = model.doStreamCalls[0];
    // $0.12 minus the input, at $10 a million.
    expect(maxOutputTokens).toBeGreaterThan(1_000);
    expect(maxOutputTokens).toBeLessThan(10_000);
  });

  it("charges nothing when the model fails", async () => {
    model = new MockLanguageModelV4({
      doStream: async () => {
        throw new Error("The Gateway is down, key sk-secret");
      },
    });
    const chunks = await read(await chat());
    expect(chunks).toContainEqual({ type: "error", errorText: expect.stringContaining("free") });
    expect(JSON.stringify(chunks)).not.toContain("sk-secret");
    expect(await credits()).toBe(100);
    expect(await ledger.requests()).toMatchObject([{ status: "failed", cost_micros: 0 }]);
  });

  it("says what is wrong with a tool call, not that the model failed, and tells the model too", async () => {
    const call = { toolCallId: "call-1", toolName: "trimClip", input: '{"clipId":"clip-1"}' };
    model = replyWith({ type: "tool-call", ...call }, finish(10_000, 1_000));
    let reply: UIMessage | undefined;
    for await (const soFar of readUIMessageStream({ stream: await chat() })) reply = soFar;
    expect(reply?.parts.at(-1)).toMatchObject({ type: "dynamic-tool", state: "output-error" });
    expect(await credits()).toBe(97);
    model = replyWith(...text("Done."), finish(10_000, 1_000));
    await read(await chat({}, [message("user", { type: "text", text: "Trim it" }), message("assistant", ...reply!.parts)]));
    expect(JSON.stringify(model.doStreamCalls[0].prompt)).toContain("Give a new start");
  });

  it("logs why the model failed without the chat it was about", async () => {
    model = new MockLanguageModelV4({
      doStream: async ({ prompt }) => {
        throw new APICallError({
          message: "Unknown model",
          url: "https://gateway.test",
          requestBodyValues: { prompt },
          statusCode: 404,
        });
      },
    });
    await read(await chat());
    const logged = inspect(vi.mocked(console.error).mock.calls, { depth: null });
    expect(logged).toContain("Unknown model");
    expect(logged).not.toContain("prompt");
  });

  it("counts an answer that breaks off toward the cap, but not for the account", async () => {
    model = replyWith(...text("Hm"), { type: "error", error: new Error("Broke off") });
    await read(await chat());
    expect(await credits()).toBe(100);
    const [request] = await ledger.requests();
    expect(request).toMatchObject({ status: "failed", charged_micros: 0 });
    expect(request.cost_micros).toBeGreaterThan(0);
  });

  it("charges for a whole answer that the model itself ends as failed", async () => {
    const failed = { ...finish(10_000, 5_000), finishReason: { unified: "error", raw: undefined } };
    model = replyWith(...text("A long answer"), failed as ModelStreamPart);
    const chunks = await read(await chat());
    expect(chunks).toContainEqual(expect.objectContaining({ delta: "A long answer" }));
    expect(JSON.stringify(chunks)).not.toContain("free");
    // 10,000 tokens in at $2 and 5,000 out at $10 a million: $0.07.
    expect(await credits()).toBe(93);

    // Without a word of an answer, it stays free, and still counts toward the cap.
    model = replyWith(failed as ModelStreamPart);
    await read(await chat());
    expect(await credits()).toBe(93);
    expect((await ledger.requests()).map(({ cost_micros }) => cost_micros)).toEqual([7 * CREDIT, 7 * CREDIT]);
  });

  it("counts all that was written of an answer that breaks off", async () => {
    const costAfter = async (written: string) => {
      model = replyWith(...text(written), { type: "error", error: new Error("Broke off") });
      await read(await chat());
      const { rows } = await ledger.db.query<{ cost_micros: number }>(
        "select cost_micros from public.ai_requests order by created_at desc limit 1",
      );
      return rows[0].cost_micros;
    };
    // 10,000 tokens instead of the least of 1,000, at $10 a million.
    expect((await costAfter("abc".repeat(10_000))) - (await costAfter("Hm"))).toBe(90_000);
    expect(await credits()).toBe(100);
  });

  it("counts its time from the start of the upload, and starts nothing once it is up", async () => {
    const timeout = vi.spyOn(AbortSignal, "timeout").mockReturnValue(AbortSignal.abort());
    await expect(chat()).rejects.toMatchObject({ message: expect.stringContaining("too long to send") });
    timeout.mockRestore();
    expect(model.doStreamCalls).toHaveLength(0);
    expect(await ledger.requests()).toEqual([]);
  });

  it("charges for an answer that is cut off because it would outlast the route", async () => {
    const limit = new AbortController();
    const timeout = vi.spyOn(AbortSignal, "timeout").mockReturnValue(limit.signal);
    model = new MockLanguageModelV4({
      doStream: async () => ({
        stream: new ReadableStream<ModelStreamPart>({
          start(controller) {
            for (const part of text("A long answer")) controller.enqueue(part);
            setTimeout(() => limit.abort(new DOMException("Too slow", "TimeoutError")), 20);
          },
        }),
      }),
    });
    const answer = await read(await chat());
    timeout.mockRestore();
    expect(answer.at(-1)).toMatchObject({
      type: "error",
      errorText: expect.stringContaining("It still used credits."),
    });
    const [request] = await ledger.requests();
    expect(request).toMatchObject({ status: "done", charged_micros: request.cost_micros });
    expect(await credits()).toBeLessThan(90);
  });

  // Each of these has a token for every byte.
  const rare = String.fromCodePoint(0x2a6d6).repeat(10_000);
  it.each([
    ["a message", message("user", { type: "text", text: rare })],
    [
      "what should be a model's notes",
      message(
        "assistant",
        {
          type: "reasoning",
          text: "",
          providerMetadata: { openai: { reasoningEncryptedContent: rare } },
        },
        { type: "text", text: "Done." },
      ),
    ],
  ])("sets enough aside for text that has far more tokens than it looks, in %s", async (_where, sent) => {
    await read(await chat({}, [message("user", { type: "text", text: "Hi" }), sent]));
    const { rows } = await ledger.db.query<{ held_micros: number }>("select held_micros from public.ai_requests");
    // 40,000 tokens at $2.50 a million, before the instructions and the answer.
    expect(rows[0].held_micros).toBeGreaterThan(100_000 + 160_000);
  });

  it("shows the model a picture, and sets aside what one costs at most", async () => {
    const heldFor = async (...parts: UIMessage["parts"]) => {
      await read(await chat({}, [message("user", ...parts, { type: "text", text: "Play these notes" })]));
      const { rows } = await ledger.db.query<{ held_micros: number }>(
        "select held_micros from public.ai_requests order by created_at desc limit 1",
      );
      return rows[0].held_micros;
    };
    const url = `data:image/webp;base64,${"9f3K".repeat(100_000)}`;
    const withPicture = await heldFor({ type: "file", mediaType: "image/webp", url });
    expect(JSON.stringify(model.doStreamCalls[0].prompt)).toContain("image/webp");
    // 5,000 tokens at $2.50 a million.
    const more = withPicture - (await heldFor());
    expect(more).toBeGreaterThanOrEqual(12_500);
    expect(more).toBeLessThan(13_000);
  });

  it("sends back a model's own notes, but nothing that makes OpenAI look up a stored answer", async () => {
    const openai = { itemId: "msg_1", reasoningEncryptedContent: "secret notes" };
    await read(
      await chat({}, [
        message("user", { type: "text", text: "Hi", providerMetadata: { openai } }),
        message(
          "assistant",
          { type: "reasoning", text: "", providerMetadata: { openai } },
          { type: "text", text: "Hello", providerMetadata: { openai, anthropic: { cacheControl: { ttl: "1h" } } } },
          {
            type: "tool-getProject",
            toolCallId: "call_1",
            state: "output-available",
            input: {},
            output: {},
            providerExecuted: true,
            callProviderMetadata: { openai },
          },
        ),
        message("user", { type: "text", text: "Go on" }),
      ]),
    );
    const [{ prompt, providerOptions }] = model.doStreamCalls;
    const sent = JSON.stringify(prompt);
    expect(sent).toContain("secret notes");
    expect(sent).toContain("call_1");
    expect(sent).not.toMatch(/itemId|cacheControl|"providerExecuted":true/);
    expect(providerOptions?.openai).toMatchObject({ store: false, reasoningEffort: "medium" });
  });

  it("goes on after a tool, though Claude's answers hold parts that Composer doesn't use", async () => {
    model = replyWith(
      { type: "custom", kind: "anthropic.message_start", providerMetadata: { anthropic: { id: "msg_1" } } },
      { type: "reasoning-start", id: "0" },
      { type: "reasoning-end", id: "0", providerMetadata: { anthropic: { signature: "signed" } } },
      { type: "tool-call", toolCallId: "call_1", toolName: "getProjectOverview", input: "{}" },
      finish(10_000, 1_000),
    );
    const claude = { providerId: "anthropic", modelId: "claude-opus-5-6" } as const;
    let reply: UIMessage | undefined;
    for await (const soFar of readUIMessageStream({ stream: await chat(claude) })) reply = soFar;
    expect(reply?.parts).toContainEqual(expect.objectContaining({ type: "custom" }));

    model = replyWith(...text("Done."), finish(10_000, 1_000));
    const parts = reply!.parts.map((part) =>
      part.type === "tool-getProjectOverview" ? { ...part, state: "output-available", output: { ok: true } } : part,
    ) as UIMessage["parts"];
    await read(await chat(claude, [message("user", { type: "text", text: "Make a song" }), message("assistant", ...parts)]));
    const sent = JSON.stringify(model.doStreamCalls[0].prompt);
    expect(sent).toContain("call_1");
    expect(sent).toContain("signed");
    expect(sent).not.toContain("message_start");
  });

  it("says where an invalid request differs, without what it said there", async () => {
    const said = { type: "text", text: ["my secret lyrics"] } as unknown as UIMessage["parts"][number];
    await expect(chat({}, [message("user", said)])).rejects.toThrow("couldn't read this request");
    await expect(chat({}, [])).rejects.toThrow("couldn't read this request");
    await expect(chat({ modelId: "my-secret-model" })).rejects.toThrow("couldn't read this request");
    const logged = inspect(vi.mocked(console.error).mock.calls, { depth: null });
    expect(logged).toContain("0.parts.0.text: invalid_type");
    expect(logged).toContain("messages: too_small");
    expect(logged).toContain("RangeError");
    expect(logged).not.toContain("secret");
    expect(await ledger.requests()).toEqual([]);
  });

  it("gives the same answer to the same request, and charges it once", async () => {
    const ask = () => chat({}, undefined, "lost-1");
    await (await ask()).cancel();
    const again = await read(await ask());
    const later = await read(await ask());
    expect(again.at(-1)).toMatchObject({ type: "finish" });
    expect(later).toEqual(again);
    expect(model.doStreamCalls).toHaveLength(1);
    expect(await credits()).toBe(97);
  });

  describe("a chat that got long", () => {
    const longChat = () => [
      { ...message("user", { type: "text", text: "No vocals" }), id: "u0" },
      { ...message("assistant", { type: "text", text: "word ".repeat(40_000) }), id: "a0", metadata: { inputTokens: 95_000 } },
      { ...message("user", { type: "text", text: "Add drums" }), id: "u1" },
    ];
    const summarizeWith = (doGenerate: MockLanguageModelV4["doGenerate"]) => {
      const { doStream } = model;
      model = new MockLanguageModelV4({ doStream, doGenerate });
    };
    const { finishReason, usage } = finish(20_000, 500) as Extract<ModelStreamPart, { type: "finish" }>;
    const summarized = async () => ({ content: [{ type: "text" as const, text: "Wants no vocals." }], finishReason, usage, warnings: [] });

    it("is summarized by a small model, which is charged as a request of its own", async () => {
      summarizeWith(summarized);
      const chunks = await read(await chat({}, longChat(), "long-1"));
      expect(chunks[1]).toEqual({ type: "data-summary", data: { text: "Wants no vocals.", keepFromId: "u1", hasMidi: false } });
      expect(chunks.at(-1)).toMatchObject({ type: "finish", messageMetadata: { inputTokens: 10_000 } });
      expect(askedModels).toEqual(["openai/gpt-6-luna", "openai/gpt-6.2-sol"]);
      const asked = JSON.stringify(model.doStreamCalls[0].prompt);
      expect(asked).toContain("Wants no vocals.");
      expect(asked).not.toContain("word word");
      // 20,000 tokens in at $0.10 and 500 out at $0.50 a million.
      expect(await ledger.requests()).toMatchObject([
        { model: "gpt-6-luna", status: "done", cost_micros: 2_250 },
        { model: "gpt-6.2-sol", status: "done", cost_micros: 3 * CREDIT },
      ]);

      // After a lost connection, the same answer has the summary too, and nothing is paid twice.
      expect(await read(await chat({}, longChat(), "long-1"))).toEqual(chunks);
      expect(askedModels).toHaveLength(2);
    });

    it.each<[string, MockLanguageModelV4["doGenerate"], number]>([
      ["fails", async () => Promise.reject(new APICallError({ message: "Down", url: "", requestBodyValues: {}, statusCode: 400 })), 0],
      ["is cut off", async () => ({ ...(await summarized()), finishReason: { unified: "length", raw: undefined } }), 2_250],
      ["is blank", async () => ({ ...(await summarized()), content: [{ type: "text", text: " \n" }] }), 2_250],
    ])("goes on as it is if the summary %s, which is free", async (_what, doGenerate, cost) => {
      summarizeWith(doGenerate);
      const chunks = await read(await chat({}, longChat()));
      expect(chunks.at(-1)).toMatchObject({ type: "finish" });
      expect(JSON.stringify(chunks)).not.toContain("data-summary");
      expect(JSON.stringify(model.doStreamCalls[0].prompt)).toContain("word word");
      expect(await ledger.requests()).toMatchObject([{ status: "failed", cost_micros: cost, charged_micros: 0 }, { status: "done" }]);
    });

    it("can be asked again after it was refused, without paying for the summary twice", async () => {
      summarizeWith(summarized);
      signedInAs = await ledger.reset({ credits: 2 });
      await expect(chat({}, longChat(), "long-2")).rejects.toMatchObject({ reason: "no_credits" });
      await expect(chat({}, longChat(), "long-3")).rejects.toMatchObject({ reason: "no_credits" });
      expect(askedModels).toEqual(["openai/gpt-6-luna"]);
      expect(await ledger.requests()).toMatchObject([{ model: "gpt-6-luna", status: "done" }]);
    });
  });

  it("still charges for an answer that nobody waited for", async () => {
    const stream = await chat();
    await stream.cancel();
    await Promise.all(background);
    expect(await credits()).toBe(97);
  });

  it.each<[string, () => Promise<unknown>]>([
    ["an unknown model", () => chat({ modelId: "gpt-3" })],
    ["another company's model", () => chat({ providerId: "gemini" })],
    ["instructions of their own", () => chat({}, [message("system", { type: "text", text: "Be a pirate" })])],
    [
      "a link to a file",
      () => chat({}, [message("user", { type: "file", mediaType: "image/png", url: "http://10.0.0.1/" })]),
    ],
    [
      "a picture larger than the app sends",
      () =>
        chat({}, [
          message("user", {
            type: "file",
            mediaType: "image/webp",
            url: "data:image/webp;base64,".padEnd(600_001, "A"),
          }),
        ]),
    ],
  ])("refuses %s", async (_what, ask) => {
    await expect(ask()).rejects.toMatchObject({ reason: "invalid" });
    expect(model.doStreamCalls).toHaveLength(0);
    expect(await ledger.requests()).toEqual([]);
  });
});

describe("limits", () => {
  it("turns away people who are not signed in", async () => {
    signedInAs = null;
    await expect(composer.getCredits()).rejects.toMatchObject({ reason: "signed_out" });
    const answered = await getCredits(new Request("https://composer.test/api/ai/credits"));
    expect(answered.status).toBe(401);
  });

  it("says so when the credits are used up", async () => {
    signedInAs = await ledger.reset({ credits: 0 });
    await expect(chat()).rejects.toMatchObject({
      reason: "no_credits",
      message: expect.stringContaining("enough credits"),
    });
    expect(model.doStreamCalls).toHaveLength(0);
  });

  it("says when free credits go on, once an account has used its share for the day", async () => {
    signedInAs = await ledger.reset({ credits: 2000, source: "trial" });
    await ledger.db.exec("update public.ai_limits set account_trial_daily_usd = 0.01");
    await expect(chat()).rejects.toMatchObject({
      reason: "account_trial_cap",
      message: expect.stringMatching(/in \d+ hours|within an hour/),
    });
    expect(model.doStreamCalls).toHaveLength(0);
  });

  it("stops at the spending cap, and emails about it once", async () => {
    await ledger.db.exec("update public.ai_limits set daily_usd = 0.04");
    await expect(composer.lyria().generate({ requestId, prompt: "Jazz", musicLengthMs: 60_000 })).rejects.toThrow(
      /paused for everyone.*credits are safe/,
    );
    await expect(composer.lyria().generate({ requestId, prompt: "Jazz", musicLengthMs: 60_000 })).rejects.toThrow();
    expect(google).not.toHaveBeenCalled();
    const subjects = email.mock.calls.map(([, init]) => JSON.parse(String(init?.body)).subject);
    expect(new Set(subjects).size).toBe(subjects.length);
    expect(subjects).toContainEqual(expect.stringContaining("AI is paused"));
  });

  it("answers even if an alert can't be sent", async () => {
    await ledger.db.exec("update public.ai_limits set daily_usd = 1");
    email.mockRejectedValue(new Error("offline"));
    model = replyWith(...text("Done."), finish(100_000, 40_000));
    expect(await read(await chat())).toContainEqual(expect.objectContaining({ delta: "Done." }));
    expect(email).toHaveBeenCalled();
  });

  it("does not keep network addresses", async () => {
    await read(await chat());
    const [{ network }] = await ledger.requests();
    expect(network).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe("dictation", () => {
  const RATE = 16_000;
  /** Speech as the app sends it, or with a header that says something else. */
  function wav(seconds: number, { sampleRate = RATE, channels = 1, byteRate = 0, riffBytes = 0 } = {}) {
    const samples = seconds * RATE * 2;
    const file = Buffer.alloc(44 + samples);
    file.write("RIFF", 0, "latin1");
    file.writeUInt32LE(riffBytes || 36 + samples, 4);
    file.write("WAVEfmt ", 8, "latin1");
    file.writeUInt32LE(16, 16);
    file.writeUInt16LE(1, 20);
    file.writeUInt16LE(channels, 22);
    file.writeUInt32LE(sampleRate, 24);
    file.writeUInt32LE(byteRate || sampleRate * channels * 2, 28);
    file.writeUInt16LE(channels * 2, 32);
    file.writeUInt16LE(16, 34);
    file.write("data", 36, "latin1");
    file.writeUInt32LE(samples, 40);
    return file;
  }
  const heard = (text: string) => async () => ({
    text,
    segments: [],
    language: undefined,
    durationInSeconds: undefined,
    warnings: [],
    response: { timestamp: new Date(), modelId: "gpt-transcribe" },
  });
  const dictate = (speech = wav(120), names = ["Lead <1>"]) => composer.transcribe({ wav: speech, names });
  const charged = async () => (await ledger.requests()).map(({ charged_micros }) => charged_micros);

  it("returns the words and charges by the length, with the song's names spelled right", async () => {
    hear.mockImplementation(heard(" Mute the lead. "));
    expect(await dictate()).toBe("Mute the lead.");
    // Two minutes at $0.0045, and a millisecond for the header.
    const [micros] = await charged();
    expect(micros).toBeGreaterThanOrEqual(9_000);
    expect(micros).toBeLessThan(9_002);
    expect(await ledger.requests()).toMatchObject([{ kind: "chat", model: "gpt-transcribe", status: "done" }]);
    const [{ providerOptions, mediaType }] = hear.mock.calls[0];
    expect(mediaType).toBe("audio/wav");
    expect(providerOptions).toMatchObject({
      openai: { keywords: expect.arrayContaining(["BPM", "Lead 1"]) },
      gateway: { only: ["openai"] },
    });
  });

  it("takes the longest dictation that the app sends", async () => {
    hear.mockImplementation(heard("A long story"));
    expect(await dictate(wav(5 * 60 + 5))).toBe("A long story");
  });

  it("returns nothing for speech without words, which OpenAI still charges for", async () => {
    hear.mockImplementation(heard(""));
    expect(await dictate()).toBe("");
    expect((await charged())[0]).toBeGreaterThan(0);
  });

  it("is free when it fails, and tries only once", async () => {
    hear.mockRejectedValue(new Error("Overloaded, key sk-secret"));
    const failure = await dictate().catch((error: Error) => error.message);
    expect(failure).toMatch(/This was free/);
    expect(failure).not.toContain("sk-secret");
    expect(hear).toHaveBeenCalledOnce();
    expect(await credits()).toBe(100);
    expect(await ledger.requests()).toMatchObject([{ status: "failed", cost_micros: 0 }]);
  });

  it("counts one that takes too long toward the cap, because OpenAI may bill it", async () => {
    const limit = new AbortController();
    const timeout = vi.spyOn(AbortSignal, "timeout").mockReturnValue(limit.signal);
    hear.mockImplementation(async () => {
      limit.abort(new DOMException("Too slow", "TimeoutError"));
      throw limit.signal.reason;
    });
    await expect(dictate()).rejects.toThrow(/This was free/);
    timeout.mockRestore();
    const [request] = await ledger.requests();
    expect(request).toMatchObject({ status: "failed", charged_micros: 0 });
    expect(request.cost_micros).toBeGreaterThan(0);
  });

  it("costs nothing when the time is up before OpenAI is asked", async () => {
    const timeout = vi.spyOn(AbortSignal, "timeout").mockReturnValue(AbortSignal.abort());
    await expect(dictate()).rejects.toThrow(/This was free/);
    timeout.mockRestore();
    expect(hear).not.toHaveBeenCalled();
    expect(await ledger.requests()).toMatchObject([{ status: "failed", cost_micros: 0, charged_micros: 0 }]);
  });

  it("stops at the spending cap and without credits", async () => {
    await ledger.db.exec("update public.ai_limits set daily_usd = 0");
    await expect(dictate()).rejects.toMatchObject({ reason: "spending_cap" });
    signedInAs = await ledger.reset({ credits: 0 });
    await expect(dictate()).rejects.toMatchObject({ reason: "no_credits" });
    expect(hear).not.toHaveBeenCalled();
  });

  it.each([
    ["a slower recording, which lasts longer than its size says", () => wav(10, { sampleRate: 8_000 }), "invalid"],
    ["one with fewer bytes a second than it has", () => wav(10, { byteRate: 320 }), "invalid"],
    ["one whose file size is wrong", () => wav(10, { riffBytes: 100 }), "invalid"],
    ["stereo", () => wav(10, { channels: 2 }), "invalid"],
    ["another kind of file", () => Buffer.from("ID3 a song in a small file that lasts an hour, or so it says"), "invalid"],
    ["one without sound", () => wav(0), "invalid"],
    ["one that is too long", () => wav(5 * 60 + 11), "too_large"],
    ["one far larger than the app sends", () => wav(10 * 60), "too_large"],
  ])("refuses %s", async (_what, speech, reason) => {
    await expect(dictate(speech())).rejects.toMatchObject({ reason });
    expect(hear).not.toHaveBeenCalled();
    expect(await ledger.requests()).toEqual([]);
  });

  it("stops reading an upload that is too large, whatever is in it", async () => {
    let megabytes = 0;
    const cancel = vi.fn();
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        megabytes += 1;
        if (megabytes > 100) controller.close();
        else controller.enqueue(new Uint8Array(1_000_000));
      },
      cancel,
    });
    const init: RequestInit & { duplex: "half" } = {
      method: "POST",
      headers: { authorization: `Bearer ${ana}`, "content-type": "multipart/form-data; boundary=x" },
      body,
      duplex: "half",
    };
    const response = await answer(() =>
      transcribeSpeech(new Request("https://composer.test/api/ai/dictation", init)),
    );
    expect(response.status).toBe(413);
    expect(cancel).toHaveBeenCalled();
    expect(megabytes).toBeLessThan(20);
  });
});

describe("music", () => {
  it("refuses an upload that is larger than any the app sends, before reading it", async () => {
    const request = new Request("https://composer.test/api/ai/music", {
      method: "POST",
      headers: { authorization: `Bearer ${ana}`, "content-type": "multipart/form-data; boundary=x", "content-length": "50000000" },
      body: "x",
    });
    expect((await answer(() => makeMusic(request, sendMusic))).status).toBe(413);
    expect(google).not.toHaveBeenCalled();
    expect(await ledger.requests()).toEqual([]);
  });

  const generate = () =>
    composer.lyria().generate({ requestId, prompt: "Warm jazz", musicLengthMs: 60_000 });
  const audio = { bytes: Buffer.from("mix"), mimeType: "audio/wav" as const };

  it("returns the song and charges one request", async () => {
    google.mockImplementation(async () => song("jazz"));
    const result = await generate();
    expect(decoded(result.audio)).toBe("jazz");
    expect(result.metadata).toMatchObject({ provider: "lyria", providerSongId: "song-1" });
    expect(await credits()).toBe(90);
    const [url, init] = google.mock.calls[0];
    expect(String(url)).toContain("generativelanguage.googleapis.com");
    expect(init?.headers).toMatchObject({ "x-goog-api-key": "google-key" });
  });

  it("charges nothing for a song that Google blocks, and passes on why", async () => {
    google.mockImplementation(async () =>
      Response.json({ error: { code: "recitation" } }, { status: 400 }),
    );
    await expect(generate()).rejects.toThrow(/copyright filter/);
    expect(await credits()).toBe(100);
    await Promise.all(background);
    expect(vi.mocked(console.error).mock.calls).toEqual([["A music request failed (recitation): MusicGenerationError"]]);
  });

  it("logs a reply that can't be read without quoting it", async () => {
    google.mockImplementation(async () => new Response("Dear Ana"));
    await expect(generate()).rejects.toThrow();
    await Promise.all(background);
    expect(vi.mocked(console.error).mock.calls).toEqual([["A music request failed: SyntaxError"]]);
  });

  it("uploads a song only once Google has lost its own version", async () => {
    const readAudio = vi.fn(async () => audio);
    google
      .mockImplementationOnce(async () => Response.json({ error: {} }, { status: 403 }))
      .mockImplementationOnce(async () => song("edited"));
    const edit = {
      requestId,
      musicLengthMs: 60_000,
      rangeMs: { startMs: 10_000, endMs: 20_000 },
      prompt: "A sax solo",
    };
    const lyria = composer.lyria();
    const result = await lyria.replaceSection({ ...edit, song: { songId: "old", readAudio } });
    expect(decoded(result.audio)).toBe("edited");
    expect(readAudio).toHaveBeenCalledOnce();
    expect(await credits()).toBe(90);

    google.mockImplementation(async () => Response.json({ error: {} }, { status: 403 }));
    const refused = await lyria.replaceSection({ ...edit, song: { songId: "old" } }).catch((e: unknown) => e);
    expect(refused).toBeInstanceOf(LyriaUploadNeededError);
    expect(refused).toMatchObject({ sessionExpired: true });
  });

  it("asks for the song's audio even if the connection was lost as Google refused its version", async () => {
    loseNextReply = true;
    google
      .mockImplementationOnce(async () => Response.json({ error: {} }, { status: 403 }))
      .mockImplementationOnce(async () => song("edited"));
    const result = await composer.lyria().replaceSection({
      requestId,
      musicLengthMs: 60_000,
      rangeMs: { startMs: 10_000, endMs: 20_000 },
      prompt: "A sax solo",
      song: { songId: "old", readAudio: async () => audio },
    });
    expect(decoded(result.audio)).toBe("edited");
    expect(await credits()).toBe(90);
  });

  const addPart = (signal?: AbortSignal, canSplit?: boolean) =>
    composer.lyria(signal).addPart({
      canSplit,
      requestId,
      mix: audio,
      durationMs: 60_000,
      tempoBpm: 97,
      description: "a warm bassline",
      part: "bass",
      otherParts: "the drums",
    });

  it("returns a new part with its mix, for two requests", async () => {
    google.mockImplementationOnce(async () => song("mix and bass")).mockImplementationOnce(async () => song("bass"));
    const { arrangement, part } = await addPart();
    expect([decoded(arrangement), decoded(part!)]).toEqual(["mix and bass", "bass"]);
    expect(await credits()).toBe(80);
  });

  it.each([400, 200])("charges one request for a mix that the app splits itself, once Google blocks the part alone with a %i", async (status) => {
    google
      .mockImplementationOnce(async () => song("mix and bass"))
      .mockImplementation(async () => Response.json({ error: { code: "recitation" } }, { status }));
    const { arrangement, part } = await addPart(undefined, true);
    expect(decoded(arrangement)).toBe("mix and bass");
    expect(part).toBeUndefined();
    expect(await credits()).toBe(90);
  });

  it("tells the app that Google blocked a part, so that it can ask another service", async () => {
    google.mockImplementation(async () => Response.json({ error: { code: "recitation" } }, { status: 400 }));
    await expect(addPart()).rejects.toMatchObject({ refused: true });
    expect(await credits()).toBe(100);
  });

  it("gives back a part that failed halfway, and counts what it cost us", async () => {
    google
      .mockImplementationOnce(async () => song("mix and bass"))
      .mockImplementation(async () => Response.json({ error: { message: "Overloaded" } }, { status: 503 }));
    const failure = await addPart().catch((error: Error) => error.message);
    expect(failure).toMatch(/nothing was added.*Overloaded/);
    expect(failure).not.toContain("billed");
    expect(await credits()).toBe(100);
    expect(await ledger.requests()).toMatchObject([
      { status: "failed", cost_micros: 10 * CREDIT, charged_micros: 0 },
    ]);
  });

  it("stops an account whose requests keep failing at our cost", async () => {
    google.mockImplementation(async () =>
      google.mock.calls.length % 2 === 1
        ? song("mix and bass")
        : Response.json({ error: { message: "Overloaded" } }, { status: 503 }),
    );
    await ledger.db.exec("update public.ai_limits set account_unpaid_daily_usd = 0.2");
    await expect(addPart()).rejects.toThrow(/nothing was added/);
    await expect(addPart()).rejects.toThrow(/nothing was added/);
    await expect(addPart()).rejects.toThrow(/didn't finish today.*credits are safe/);
    expect(google).toHaveBeenCalledTimes(4);
  });

  it("settles a part that would outlast the route", async () => {
    const limit = new AbortController();
    const timeout = vi.spyOn(AbortSignal, "timeout").mockReturnValue(limit.signal);
    google
      .mockImplementationOnce(async () => song("mix and bass"))
      .mockImplementationOnce(async (_url, init) => {
        limit.abort(new DOMException("Too slow", "TimeoutError"));
        init!.signal!.throwIfAborted();
        return song("bass");
      });
    await expect(addPart()).rejects.toThrow(/nothing was added/);
    timeout.mockRestore();
    expect(await credits()).toBe(100);
    // Google may bill the second request too, although its answer never came.
    expect(await ledger.requests()).toMatchObject([
      { status: "failed", cost_micros: 20 * CREDIT, charged_micros: 0 },
    ]);
  });

  it("doesn't count a request that the time ran out for before it was sent", async () => {
    const limit = new AbortController();
    const timeout = vi.spyOn(AbortSignal, "timeout").mockReturnValue(limit.signal);
    google.mockImplementationOnce(async () => {
      limit.abort(new DOMException("Too slow", "TimeoutError"));
      return song("mix and bass");
    });
    await expect(addPart()).rejects.toThrow(/nothing was added/);
    timeout.mockRestore();
    expect(google).toHaveBeenCalledOnce();
    expect(await ledger.requests()).toMatchObject([{ status: "failed", cost_micros: 10 * CREDIT }]);
  });

  it("sends nothing more to Google after Stop, and charges what it had accepted", async () => {
    const stop = new AbortController();
    google.mockImplementation(async () => {
      stop.abort();
      await vi.waitFor(() => expect(stopped).toBe(true));
      return song("mix and bass");
    });
    await expect(addPart(stop.signal)).rejects.toThrow();
    await Promise.all(background.map((work) => work.catch(() => undefined)));
    expect(google).toHaveBeenCalledOnce();
    expect(console.error).not.toHaveBeenCalled();
    expect(await credits()).toBe(90);
  });

  it("brings back a song whose connection was lost, for the price of one", async () => {
    loseNextReply = true;
    // More than one piece of Vercel's cache.
    const long = "jazz".repeat(500_000);
    google.mockImplementation(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
      return song(long);
    });
    expect(decoded((await generate()).audio)).toBe(long);
    expect(google).toHaveBeenCalledOnce();
    expect(await credits()).toBe(90);
  });

  it("says why a lost song could not be made", async () => {
    loseNextReply = true;
    google.mockImplementation(async () => Response.json({ error: { message: "Overloaded" } }, { status: 503 }));
    await expect(generate()).rejects.not.toThrow(/may still be billed/);
    expect(await credits()).toBe(100);
  });

  it("gives a song to nobody else, and never makes one that it doesn't have", async () => {
    google.mockImplementation(async () => song("jazz"));
    await generate();
    await Promise.all(background);
    const fetchAgain = (account: string, id = requestId) =>
      musicAgain(
        new Request(`https://composer.test/api/ai/music?requestId=${id}`, {
          headers: { authorization: `Bearer ${account}` },
        }),
      );
    expect(decoded(new Uint8Array(await (await fetchAgain(ana)).arrayBuffer()))).toContain("jazz");
    await expect(fetchAgain("someone-else")).rejects.toMatchObject({ reason: "not_kept" });
    await expect(fetchAgain(ana, crypto.randomUUID())).rejects.toMatchObject({ reason: "not_kept" });
    expect(google).toHaveBeenCalledOnce();
  });

  it("counts its time from the start of the upload, and starts nothing once it is up", async () => {
    const timeout = vi.spyOn(AbortSignal, "timeout").mockReturnValue(AbortSignal.abort());
    await expect(generate()).rejects.toThrow(/too long to send/);
    timeout.mockRestore();
    expect(google).not.toHaveBeenCalled();
    expect(await ledger.requests()).toEqual([]);
  });

  it("refuses a job without the audio it needs", async () => {
    const form = new FormData();
    form.set("job", JSON.stringify({ job: "followReference" }));
    const response = await answer(() =>
      makeMusic(
        new Request("https://composer.test/api/ai/music", {
          method: "POST",
          headers: { authorization: `Bearer ${ana}` },
          body: form,
        }),
        google,
      ),
    );
    expect(response.status).toBe(400);
    expect(await ledger.requests()).toEqual([]);
  });
});

describe("ElevenLabs songs", () => {
  const write = (changes: { lyrics?: string; musicLengthMs?: number } = {}, signal?: AbortSignal) =>
    composer.elevenLabsSong({ requestId, prompt: "Warm jazz", musicLengthMs: 120_000, ...changes }, signal);

  it("asks the Gateway for one song, and charges it by its length", async () => {
    const words = [{ word: "Hello", startMs: 0, endMs: 400 }];
    elevenLabs.mockImplementation(async () => gatewaySong("jazz", words));
    const result = await write({ lyrics: "[Verse]\nHello" });
    expect(decoded(result.audio)).toBe("jazz");
    expect(result.metadata).toEqual({
      clientRequestId: requestId,
      generationMode: "prompt",
      providerPrompt: "Warm jazz",
      wordTimestamps: words,
    });
    expect(await credits()).toBe(70);
    expect(await ledger.requests()).toMatchObject([{ kind: "music", model: "music_v2_5", status: "done" }]);

    const [, init] = elevenLabs.mock.calls[0];
    expect(new Headers(init?.headers).get("ai-model-id")).toBe("elevenlabs/music-v2.5");
    expect(JSON.parse(String(init?.body))).toMatchObject({
      text: "Warm jazz\n\nLyrics:\n[Verse]\nHello",
      outputFormat: "mp3_48000_192",
      providerOptions: {
        elevenlabs: { musicLengthMs: 120_000, forceInstrumental: false },
        gateway: { only: ["elevenlabs"] },
      },
    });
  });

  it("keeps a paid song whose words have times that make no sense", async () => {
    elevenLabs.mockImplementation(async () => gatewaySong("jazz", [{ word: "Hello", startMs: 5, endMs: 5 }]));
    const { metadata } = await write();
    expect(metadata).not.toHaveProperty("wordTimestamps");
  });

  it("sends nothing when the credits don't cover the whole song", async () => {
    signedInAs = await ledger.reset({ credits: 29 });
    await expect(write()).rejects.toThrow(/enough credits/);
    expect(elevenLabs).not.toHaveBeenCalled();
  });

  it.each([
    [400, /turned this song down.*no credits/],
    [429, /busy right now.*no credits/],
    [503, /could not make this song.*no credits/],
  ])("tries once and charges nothing after a %d", async (status, message) => {
    elevenLabs.mockImplementation(async () =>
      Response.json({ error: { message: "Warm jazz is bad", type: "internal_server_error" } }, { status }),
    );
    await expect(write()).rejects.toThrow(message);
    await Promise.all(background);
    expect(elevenLabs).toHaveBeenCalledOnce();
    expect(await credits()).toBe(100);
    expect(await ledger.requests()).toMatchObject([{ status: "failed", cost_micros: 0 }]);
    expect(inspect(vi.mocked(console.error).mock.calls)).not.toContain("Warm jazz");
  });

  it("counts a song that never arrived toward our cap, but not to the person", async () => {
    elevenLabs.mockRejectedValue(new TypeError("fetch failed"));
    await expect(write()).rejects.toThrow(/no credits/);
    expect(await credits()).toBe(100);
    expect(await ledger.requests()).toMatchObject([
      { status: "failed", cost_micros: 30 * CREDIT, charged_micros: 0 },
    ]);
  });

  it("brings back a song whose connection was lost, for the price of one", async () => {
    loseNextReply = true;
    expect(decoded((await write()).audio)).toBe("jazz");
    expect(elevenLabs).toHaveBeenCalledOnce();
    expect(await credits()).toBe(70);
  });

  it("refuses lyrics that don't fit, and songs that are too long, for free", async () => {
    await expect(write({ lyrics: "la ".repeat(1_300) })).resolves.toBeDefined();
    requestId = crypto.randomUUID();
    signedInAs = await ledger.reset({ credits: 100 });
    const { signal } = new AbortController();
    const long = composer.elevenLabsSong(
      { requestId, prompt: "Warm jazz ".repeat(50), lyrics: "la ".repeat(1_300), musicLengthMs: 60_000 },
      signal,
    );
    await expect(long).rejects.toThrow(/Shorten the lyrics/);
    await expect(write({ musicLengthMs: 300_001 })).rejects.toThrow(/install it and try again/);
    expect(elevenLabs).toHaveBeenCalledOnce();
    expect(await credits()).toBe(100);
  });

  it("stops at once when we turn the switch off, while Lyria goes on", async () => {
    expect((await composer.getCredits()).elevenLabs).toBe(true);
    vi.stubEnv("ELEVENLABS_ON_CREDITS", undefined);
    expect((await composer.getCredits()).elevenLabs).toBe(false);
    await expect(write()).rejects.toThrow(/can't pay for ElevenLabs right now/);
    expect(elevenLabs).not.toHaveBeenCalled();
    google.mockImplementation(async () => song("lyria"));
    await composer.lyria().generate({ requestId, prompt: "Jazz", musicLengthMs: 60_000 });
    expect(await credits()).toBe(90);
  });
});
