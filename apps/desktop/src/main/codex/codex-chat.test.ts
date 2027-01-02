import { generateText, jsonSchema, Output, streamText, tool, type ModelMessage } from "ai";
import { beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";

import { connectionProblem } from "@composer/ai-music/connection-error";
import { CodexAppServer } from "./codex-app-server";
import { CodexChat } from "./codex-chat";
import { FakeCodex } from "./fake-codex.test-helpers";

const USAGE = { inputTokens: 100, cachedInputTokens: 60, outputTokens: 20, reasoningOutputTokens: 5, totalTokens: 120 };
const ASK: ModelMessage = { role: "user", content: "Make it faster" };
const tools = { setTempo: tool({ description: "Sets the tempo", inputSchema: z.object({ tempo: z.number() }) }) };

let codex: FakeCodex;
let chat: CodexChat;
beforeEach(() => {
  codex = new FakeCodex();
  chat = new CodexChat(new CodexAppServer(codex.start, "1.0.0"));
});

/** Plays one answer of Codex each time it gets something to answer. */
function script(...answers: ((threadId: string) => void)[]) {
  const next = (threadId: string) => setTimeout(() => answers.shift()?.(threadId));
  codex.answer = (method, { threadId }) => {
    if (method === "turn/start") next(threadId as string);
    return undefined;
  };
  return next;
}

const started = (threadId: string) => codex.notify("turn/started", { threadId, turn: { id: "turn-1" } });
const says = (threadId: string, delta: string) => codex.notify("item/agentMessage/delta", { threadId, itemId: "m", delta });
const responded = (threadId: string) => codex.notify("rawResponse/completed", { threadId, usage: USAGE });
const completed = (threadId: string, turn: object = { status: "completed" }) => codex.notify("turn/completed", { threadId, turn });
const calls = (threadId: string, callId: string, tempo: number) =>
  codex.notify("rawResponseItem/completed", {
    threadId,
    item: { type: "function_call", namespace: "composer", name: "setTempo", arguments: JSON.stringify({ tempo }), call_id: callId },
  });
const answers = (text: string) => (threadId: string) => {
  started(threadId);
  says(threadId, text);
  responded(threadId);
  completed(threadId);
};

/** One step of the chat: everything so far, and then the song as it is now. */
const step = (messages: ModelMessage[], song: string, options: { abortSignal?: AbortSignal } = {}) =>
  streamText({
    model: chat.model("gpt-6.2-astra"),
    instructions: "You help with songs.",
    messages: [...messages, { role: "user", content: song }],
    tools,
    providerOptions: { codex: { effort: "high" } },
    maxRetries: 0,
    onError: () => undefined,
    ...options,
  });

describe("CodexChat", () => {
  it("answers on the plan's normal speed, in a conversation that may do nothing else", async () => {
    script(answers("Sure."));
    const result = step([ASK], "tempo 97");
    expect(await result.text).toBe("Sure.");
    expect(await result.finishReason).toBe("stop");
    expect(await result.usage).toMatchObject({ inputTokens: 100, outputTokens: 20, inputTokenDetails: { cacheReadTokens: 60 } });

    expect(codex.methods()).toEqual(["thread/start", "thread/inject_items", "turn/start"]);
    expect(codex.paramsOf("thread/start")[0]).toMatchObject({
      model: "gpt-6.2-astra",
      baseInstructions: "You help with songs.",
      serviceTier: "default",
      approvalPolicy: "never",
      sandbox: "read-only",
      environments: [],
      ephemeral: true,
      dynamicTools: [{ name: "composer", tools: [{ name: "setTempo" }] }],
    });
    expect(codex.paramsOf("turn/start")[0]).toMatchObject({ effort: "high", input: [{ type: "text", text: "tempo 97" }] });
  });

  it("keeps the turn open while Composer runs a tool, and then answers Codex with the new song", async () => {
    const next = script(
      (threadId) => {
        started(threadId);
        says(threadId, "Faster.");
        calls(threadId, "call-1", 107);
        responded(threadId);
      },
      (threadId) => {
        says(threadId, "Done.");
        responded(threadId);
        completed(threadId);
      },
      answers("It is 107."),
    );
    const first = step([ASK], "tempo 97");
    expect(await first.toolCalls).toMatchObject([{ toolCallId: "call-1", toolName: "setTempo", input: { tempo: 107 } }]);
    expect(await first.finishReason).toBe("tool-calls");

    const held = codex.ask(1, "item/tool/call", { threadId: "thread-1", callId: "call-1" });
    const messages: ModelMessage[] = [
      ASK,
      ...(await first.response).messages,
      { role: "tool", content: [{ type: "tool-result", toolCallId: "call-1", toolName: "setTempo", output: { type: "json", value: { ok: true } } }] },
    ];
    const second = step(messages, "tempo 107");
    expect(await held).toEqual({ result: { success: true, contentItems: [{ type: "inputText", text: '{"ok":true}' }] } });
    next("thread-1");
    expect(await second.text).toBe("Done.");

    const third = step([...messages, ...(await second.response).messages, { role: "user", content: "How fast?" }], "tempo 107");
    expect(await third.text).toBe("It is 107.");
    // One conversation, which only ever gets what is new.
    expect(codex.methods()).toEqual([
      "thread/start", "thread/inject_items", "turn/start",
      "turn/steer",
      "thread/inject_items", "turn/start",
    ]);
    expect(codex.paramsOf("turn/steer")[0]).toMatchObject({ expectedTurnId: "turn-1", input: [{ text: "tempo 107" }] });
    expect(codex.paramsOf("thread/inject_items")[1]!.items).toEqual([
      { type: "message", role: "user", content: [{ type: "input_text", text: "How fast?" }] },
    ]);
  });

  it("starts over with the whole chat when it is another one", async () => {
    script(answers("One."), answers("Two."));
    await step([ASK], "tempo 97").text;
    await step([{ role: "user", content: "Hi" }, { role: "assistant", content: "Hello" }, ASK], "tempo 97").text;
    expect(codex.paramsOf("thread/start")).toHaveLength(2);
    expect(codex.paramsOf("thread/inject_items")[1]!.items).toHaveLength(3);
  });

  it("leaves out the calls of the chat so far, which Codex lists again", async () => {
    script((threadId) => {
      started(threadId);
      calls(threadId, "old", 90);
      answers("Ok.")(threadId);
    });
    const result = step(
      [
        ASK,
        { role: "assistant", content: [{ type: "tool-call", toolCallId: "old", toolName: "setTempo", input: { tempo: 90 } }] },
        { role: "tool", content: [{ type: "tool-result", toolCallId: "old", toolName: "setTempo", output: { type: "text", value: "ok" } }] },
      ],
      "tempo 90",
    );
    expect(await result.toolCalls).toEqual([]);
    expect(await result.text).toBe("Ok.");
  });

  it("stops Codex too when the user stops the chat", async () => {
    const stop = new AbortController();
    script((threadId) => {
      started(threadId);
      says(threadId, "Well");
      setTimeout(() => stop.abort());
    });
    await step([ASK], "tempo 97", { abortSignal: stop.signal }).consumeStream();
    await expect.poll(() => codex.methods()).toContain("thread/unsubscribe");
    expect(codex.paramsOf("turn/interrupt")).toEqual([{ threadId: "thread-1", turnId: "turn-1" }]);
  });

  it("asks for no answer when the user stops before Codex has read the chat", async () => {
    const stop = new AbortController();
    const read = Promise.withResolvers<object>();
    codex.answer = (method) => (method === "thread/inject_items" ? read.promise : undefined);
    const stopped = step([ASK], "tempo 97", { abortSignal: stop.signal }).consumeStream();
    await expect.poll(() => codex.methods()).toContain("thread/inject_items");
    stop.abort();
    await stopped;
    await expect.poll(() => codex.methods()).toContain("thread/unsubscribe");
    read.resolve({});
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(codex.methods()).not.toContain("turn/start");
  });

  it("ends a conversation whose turn is already over", async () => {
    const stop = new AbortController();
    script((threadId) => {
      started(threadId);
      setTimeout(() => stop.abort());
    });
    const standard = codex.answer;
    codex.answer = (method, params) => {
      if (method === "turn/interrupt") throw new Error("no active turn to interrupt");
      return standard(method, params);
    };
    await step([ASK], "tempo 97", { abortSignal: stop.signal }).consumeStream();
    await expect.poll(() => codex.methods()).toContain("thread/unsubscribe");
  });

  it("says why Codex failed, and starts a new conversation after that", async () => {
    const message = "You've hit your usage limit. Try again at 9:14 PM.";
    script((threadId) => completed(threadId, { status: "failed", error: { message, codexErrorInfo: "usageLimitExceeded" } }), answers("Hi."));
    await expect(generateText({ model: chat.model("gpt-6.2-sol"), prompt: "Hi", maxRetries: 0 })).rejects.toThrow(message);
    await expect(generateText({ model: chat.model("gpt-6.2-sol"), prompt: "Hi", maxRetries: 0 })).resolves.toMatchObject({ text: "Hi." });
  });

  it("reports a lost connection as one", async () => {
    script((threadId) =>
      completed(threadId, { status: "failed", error: { message: "stream lost", codexErrorInfo: { responseStreamDisconnected: {} } } }),
    );
    const error = await generateText({ model: chat.model("gpt-6.2-sol"), prompt: "Hi", maxRetries: 0 }).catch((reason: unknown) => reason);
    expect(connectionProblem(error)).not.toBeNull();
  });

  it("fails when Codex itself stops, and starts it again for the next question", async () => {
    script(() => codex.exit(), answers("Back."));
    await expect(generateText({ model: chat.model("gpt-6.2-sol"), prompt: "Hi", maxRetries: 0 })).rejects.toThrow("Codex stopped.");
    await expect(generateText({ model: chat.model("gpt-6.2-sol"), prompt: "Hi" })).resolves.toMatchObject({ text: "Back." });
    expect(codex.starts).toBe(2);
  });

  it("doesn't start Codex again only to end what it was doing", async () => {
    script((threadId) => {
      started(threadId);
      setTimeout(() => codex.exit());
    });
    await expect(generateText({ model: chat.model("gpt-6.2-sol"), prompt: "Hi", maxRetries: 0 })).rejects.toThrow("Codex stopped.");
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(codex.starts).toBe(1);
  });

  it("hears audio and answers in the shape that was asked for, and keeps nothing open", async () => {
    script(answers('{"key":"A minor"}'));
    const schema = { type: "object" as const, properties: { key: { type: "string" as const } } };
    const { output } = await generateText({
      model: chat.model("gpt-6.3-astra"),
      messages: [{ role: "user", content: [{ type: "text", text: "Which key?" }, { type: "file", data: new Uint8Array([1, 2, 3]), mediaType: "audio/wav" }] }],
      output: Output.object({ schema: jsonSchema<{ key: string }>(schema) }),
    });
    expect(output).toEqual({ key: "A minor" });
    expect(codex.paramsOf("turn/start")[0]).toMatchObject({
      input: [{ type: "text", text: "Which key?" }, { type: "audio", url: "data:audio/wav;base64,AQID" }],
      outputSchema: schema,
    });
    await expect.poll(() => codex.methods()).toContain("thread/unsubscribe");
  });

  it("answers many questions at once, and drops none of them", async () => {
    codex.answer = (method, { threadId }) => {
      if (method === "turn/start") setTimeout(() => answers(`From ${threadId as string}`)(threadId as string), 20);
      return undefined;
    };
    const model = chat.model("gpt-6.2-sol");
    const texts = await Promise.all(Array.from({ length: 7 }, async () => (await generateText({ model, prompt: "Hi" })).text));
    expect(new Set(texts).size).toBe(7);
  });

  it("never lets Codex run a command or change a file", async () => {
    script(answers("Ok."));
    await step([ASK], "tempo 97").text;
    await expect(codex.ask(7, "item/commandExecution/requestApproval", { threadId: "thread-1", callId: "x" })).resolves.toMatchObject({
      error: { message: "Composer does not allow this." },
    });
  });
});
