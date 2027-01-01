import type { UIMessage } from "ai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AGENT_TOOL_DEFINITIONS } from "@composer/assistant/agent-tools";
import { CHAT_EFFORTS, CHAT_MODELS, CHAT_PROVIDER_IDS, type ChatModelChoice } from "@composer/assistant/chat-models";
import { CHAT_SUMMARY_MODELS } from "@composer/assistant/chat-summary";


import { server } from "./server";
import { TestApp } from "./test-app";

const MODELS = CHAT_PROVIDER_IDS.flatMap((providerId) =>
  CHAT_MODELS[providerId].map(({ id: modelId }): ChatModelChoice => ({ providerId, modelId })),
);
/** The default of each company. Its models all take the same requests. */
const ONE_EACH = CHAT_PROVIDER_IDS.map((providerId): ChatModelChoice => ({
  providerId,
  modelId: CHAT_MODELS[providerId][0]!.id,
}));

const PICTURE = { type: "file" as const, mediaType: "image/webp", url: `data:image/webp;base64,${"9f3K".repeat(200)}` };

const wordsIn = ({ parts }: UIMessage) => parts.flatMap((part) => (part.type === "text" ? [part.text] : [])).join(" ");
/** What the model got in its latest request, as text. */
const lastAsked = () => JSON.stringify(server.gateway.asked.at(-1)!.body);

const newApp = () =>
  new TestApp({
    getProjectOverview: () => ({ ok: true, tracks: ["Keys", "Guitar"] }),
    setTempo: () => ({ ok: true, changes: ["Tempo 97 to 107 BPM"], changedSong: true }),
    generateAudio: () => ({ ok: true, wrote: "Song, bars 1–32", madeWith: "Google Lyria · 10 credits" }),
    setTrackMute: () => {
      throw new Error("There is no such track.");
    },
  });

const TWO_CALLS = {
  thinking: "First look, then change.",
  text: "Let me look.",
  calls: [
    { name: "getProjectOverview", input: {} },
    { name: "setTempo", input: { tempo: 107 } },
  ],
};

let app: TestApp;
beforeEach(() => {
  app = newApp();
});
afterEach(() => {
  expect(server.gateway.refusals).toEqual([]);
});

it.each(MODELS)("$modelId works through several steps, a failed tool and a second message", async (model) => {
  await app.pickModel(model);
  server.gateway.replies = [
    TWO_CALLS,
    // Without a word before the call, and with thinking that isn't shown.
    { thinking: "", calls: [{ name: "generateAudio", input: { prompt: "Warm jazz", bars: 32 } }] },
    { calls: [{ name: "setTrackMute", input: { trackId: "gone", mute: true } }] },
    // Fails before it runs, because the input is wrong.
    { thinking: "Trim it.", calls: [{ name: "trimClip", input: { clipId: "clip-1" } }] },
    { thinking: "All done.", text: "Your song is ready." },
    { text: "It is 107 BPM." },
  ];
  expect(wordsIn(await app.ask("Make a song", [PICTURE]))).toContain("Your song is ready.");
  expect(wordsIn(await app.ask("How fast is it?"))).toBe("It is 107 BPM.");

  expect(server.gateway.replies).toEqual([]);
  expect(app.sent.filter(({ url }) => url.endsWith("/chat"))).toHaveLength(6);
  for (const said of ["Tempo 97 to 107 BPM", "Google Lyria", "There is no such track.", "Give a new start", PICTURE.url.split(",")[1]!]) {
    expect(lastAsked()).toContain(said);
  }
  const rows = await server.ledger.requests();
  expect(rows.map(({ status, model: id }) => [status, id])).toEqual(Array(6).fill(["done", model.modelId]));
});

it.each(ONE_EACH)("$providerId gets its own thinking back", async (model) => {
  await app.pickModel(model);
  server.gateway.replies = [TWO_CALLS, { text: "Done." }];
  await app.ask("Go");
  const own = Buffer.from(`${{ gemini: "google", openai: "openai", anthropic: "anthropic" }[model.providerId]} thought: ${TWO_CALLS.thinking}`);
  expect(lastAsked()).toContain(own.toString("base64"));
});

it("takes every effort", async () => {
  for (const model of MODELS) {
    for (const effort of CHAT_EFFORTS) {
      await app.pickModel({ ...model, effort });
      server.gateway.replies = [{ text: effort }];
      expect(wordsIn(await app.ask("Hi"))).toBe(effort);
    }
  }
});

it.each(ONE_EACH.flatMap((from) => ONE_EACH.filter((to) => to !== from).map((to) => ({ from, to }))))(
  "goes on after a switch from $from.providerId to $to.providerId, also in the middle of a reply",
  async ({ from, to }) => {
    await app.pickModel(from);
    server.gateway.replies = [TWO_CALLS, { breaksOff: true, thinking: "Hm", text: "So" }];
    await expect(app.ask("Make it faster", [PICTURE])).rejects.toThrow();

    await app.pickModel(to);
    server.gateway.replies = [TWO_CALLS, { thinking: "Hm", text: "Faster now." }];
    expect(wordsIn(await app.resume())).toContain("Faster now.");

    await app.pickModel(from);
    server.gateway.replies = [TWO_CALLS, { text: "Back again." }];
    expect(wordsIn(await app.ask("And now?"))).toContain("Back again.");
  },
);

it.each(ONE_EACH)("$providerId goes on with a summary of a chat longer than one request may be, and pays for it once", async (model) => {
  await app.pickModel(model);
  for (let turn = 0; turn < 110; turn += 1) {
    app.chat.messages = [
      ...app.chat.messages,
      { id: `u${turn}`, role: "user", parts: [PICTURE, { type: "text", text: `Request ${turn}` }] },
      { id: `a${turn}`, role: "assistant", parts: [{ type: "step-start" }, { type: "text", text: "Done.", state: "done" }] },
    ];
  }
  server.gateway.replies = [{ thinking: "Hm", text: "Wants no vocals." }, TWO_CALLS, { text: "Still here." }, { text: "Bye." }];
  expect(wordsIn(await app.ask("Once more"))).toContain("Still here.");
  expect(wordsIn(await app.ask("Thanks"))).toBe("Bye.");
  expect(app.chat.messages).toHaveLength(224);

  expect(JSON.stringify(server.gateway.asked[0]!.body)).toContain("Request 80");
  for (const { body } of server.gateway.asked.slice(1)) {
    const asked = JSON.stringify(body);
    expect(asked).toContain("Wants no vocals.");
    expect(asked).toContain("Request 109");
    expect(asked).not.toContain("Request 80");
  }
  const { step } = (await app.sent.filter(({ url }) => url.endsWith("/chat")).at(-1)!.json()) as { step: { messages: unknown[] } };
  expect(step.messages.length).toBeLessThan(50);
  const rows = await server.ledger.requests();
  expect(rows.map(({ status, model: id }) => [status, id])).toEqual([
    ["done", CHAT_SUMMARY_MODELS[model.providerId]],
    ...Array(3).fill(["done", model.modelId]),
  ]);
});

describe.each(ONE_EACH)("after Stop, $providerId", (model) => {
  /** Presses Stop once the reply has this kind of part. */
  async function stopAt(isReached: (part: UIMessage["parts"][number]) => boolean) {
    const asked = app.chat.sendMessage({ text: "Write a long part" });
    await expect.poll(() => app.chat.messages.at(-1)!.parts.some(isReached)).toBe(true);
    await app.chat.stop();
    await asked;
  }

  it.each([
    ["in the middle of a tool call", {}],
    ["in a tool call after some words", { text: "Let me write that." }],
    ["after nothing but a line break", { text: "\n\n" }],
    ["in a second tool call", { calls: [...TWO_CALLS.calls, { name: "setTempo", input: { tempo: 90 } }] }],
  ])("still answers: %s", async (_when, more) => {
    await app.pickModel(model);
    let goOn = () => {};
    const pauseInCall = new Promise<void>((resolve) => {
      goOn = resolve;
    });
    server.gateway.replies = [{ thinking: "This takes a while.", calls: [{ name: "setTempo", input: { tempo: 107 } }], ...more, pauseInCall }];
    try {
      await stopAt((part) => (model.providerId === "gemini" ? part.type === "reasoning" : part.type.startsWith("tool-")));
    } finally {
      goOn();
    }
    server.gateway.replies = [TWO_CALLS, { text: "Here I am." }];
    expect(wordsIn(await app.ask("Never mind. Are you there?"))).toContain("Here I am.");
  });
});

describe.each(ONE_EACH)("when the connection is lost, $providerId", (model) => {
  beforeEach(() => {
    // Our server looks for the rest of the answer every 2 seconds.
    const wait = setTimeout;
    vi.spyOn(globalThis, "setTimeout").mockImplementation(((run: () => void, ms = 0) => wait(run, ms / 100)) as never);
    return () => vi.restoreAllMocks();
  });

  it.each([0, 1, 3, 5, 7])("goes on after %d pieces of the answer", async (pieces) => {
    await app.pickModel(model);
    server.gateway.replies = [TWO_CALLS, { text: "Got there." }];
    app.loseConnectionAfter = pieces;
    await expect(app.ask("Go")).rejects.toThrow(/connection/);
    expect(wordsIn(await app.resume())).toContain("Got there.");
    // The first step was asked for twice, and paid for once.
    expect(await server.ledger.requests()).toHaveLength(2);
  });
});

it("has a result for every tool in the list, however large", async () => {
  const names = Object.keys(AGENT_TOOL_DEFINITIONS);
  const long = "word ".repeat(2_000);
  for (const model of ONE_EACH) {
    app = newApp();
    await app.pickModel(model);
    app.chat.messages = [
      { id: "u", role: "user", parts: [{ type: "text", text: "Do everything" }] },
      {
        id: "a",
        role: "assistant",
        parts: names.flatMap((name): UIMessage["parts"] => [
          { type: "step-start" },
          { type: `tool-${name}`, toolCallId: `call-${name}`, state: "output-available", input: { a: [1, null] }, output: { long } },
        ]),
      },
    ];
    server.gateway.replies = [{ text: "All of it." }];
    expect(wordsIn(await app.ask("And?"))).toBe("All of it.");
  }
});
