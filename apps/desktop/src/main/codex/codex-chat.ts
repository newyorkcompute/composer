import { z } from "zod";

import { CodexError, toCodexError, type CodexAppServer, type CodexConversation } from "./codex-app-server";
import { TOOL_NAMESPACE } from "./codex-config";
import {
  itemKey,
  readRequest,
  textMessage,
  toolCall,
  type CallOptions,
  type CodexModel,
  type CodexRequest,
  type HistoryItem,
  type StreamPart,
} from "./codex-messages";

/** Conversations that stay open for a next message, one for each window that chats. */
const MAX_THREADS = 4;
/** Each step adds the state of the song again. A conversation this long starts over without the old ones. */
const LONG_THREAD_TOKENS = 80_000;

const usageSchema = z.object({
  inputTokens: z.number(),
  cachedInputTokens: z.number(),
  outputTokens: z.number(),
  reasoningOutputTokens: z.number(),
});
type CodexUsage = z.infer<typeof usageSchema>;

const turnSchema = z.object({ turn: z.object({ id: z.string() }) });

const notificationSchema = z.discriminatedUnion("method", [
  z.object({ method: z.literal("turn/started"), params: turnSchema }),
  z.object({
    method: z.literal("item/agentMessage/delta"),
    params: z.object({ itemId: z.string(), delta: z.string() }),
  }),
  z.object({
    method: z.literal("rawResponseItem/completed"),
    params: z.object({
      item: z.object({
        type: z.literal("function_call"),
        namespace: z.literal(TOOL_NAMESPACE),
        name: z.string(),
        arguments: z.string(),
        call_id: z.string(),
      }),
    }),
  }),
  z.object({ method: z.literal("rawResponse/completed"), params: z.object({ usage: usageSchema.nullable() }) }),
  z.object({
    method: z.literal("turn/completed"),
    params: z.object({ turn: z.object({ status: z.string(), error: z.unknown().optional() }) }),
  }),
]);

const toUsage = (usage: CodexUsage | null): Extract<StreamPart, { type: "finish" }>["usage"] => ({
  inputTokens: {
    total: usage?.inputTokens,
    noCache: usage ? usage.inputTokens - usage.cachedInputTokens : undefined,
    cacheRead: usage?.cachedInputTokens,
    cacheWrite: undefined,
  },
  outputTokens: {
    total: usage?.outputTokens,
    text: usage ? usage.outputTokens - usage.reasoningOutputTokens : undefined,
    reasoning: usage?.reasoningOutputTokens,
  },
});

type Output = ReadableStreamDefaultController<StreamPart>;

/**
 * A conversation in Codex. There, an answer with tools is one turn: Codex waits for each result and then
 * goes on. In Composer each step is a request with the whole chat, so this holds the turn open in between.
 */
class CodexThread {
  /** What Codex has read or said, to see whether a request goes on from there. */
  private readonly seen: string[] = [];
  private readonly calls = new Map<string, PromiseWithResolvers<string>>();
  /** Calls of the last step, which wait for their results. */
  private unanswered: string[] = [];
  private conversation: CodexConversation | null = null;
  private turnId: string | null = null;
  private input = "";
  private inputTokens = 0;
  /** Where the answer goes that Codex is working on. */
  private output: Output | null = null;
  private text: { id: string; content: string } | null = null;
  private usage: CodexUsage | null = null;

  constructor(
    private readonly server: CodexAppServer,
    /** The model, the instructions and the tools, which can't change halfway. */
    readonly settings: string,
    private readonly onEnd: () => void,
  ) {}

  get isWorking(): boolean {
    return this.output !== null;
  }

  /** Takes the next answer, so that no other request gets this conversation until then. */
  claim(output: Output): void {
    this.output = output;
  }

  /** The part of a request that Codex hasn't seen, or null if this is another conversation. */
  newItems({ history }: CodexRequest): HistoryItem[] | null {
    if (this.isWorking || this.inputTokens > LONG_THREAD_TOKENS) return null;
    if (!this.seen.every((key, index) => history[index] && itemKey(history[index]) === key)) return null;
    const items = history.slice(this.seen.length);
    if (this.turnId === null) return items;
    const isAnswered =
      items.length === this.unanswered.length &&
      items.every((item) => item.type === "function_call_output" && this.unanswered.includes(item.call_id));
    return isAnswered ? items : null;
  }

  async start(model: string, { instructions, tools }: CodexRequest): Promise<void> {
    this.conversation = await this.server.startThread(
      {
        model,
        // The plan's normal speed. The faster one uses it up sooner.
        serviceTier: "default",
        approvalPolicy: "never",
        sandbox: "read-only",
        environments: [],
        baseInstructions: instructions,
        experimentalRawEvents: true,
        config: { "features.apps": false },
        dynamicTools:
          tools.length > 0
            ? [{ type: "namespace", name: TOOL_NAMESPACE, description: "Works on the user's song.", tools }]
            : [],
      },
      {
        notify: (method, params) => this.notify(method, params),
        callTool: async (callId) => ({
          contentItems: [{ type: "inputText", text: await this.call(callId).promise }],
          success: true,
        }),
        close: (error) => this.fail(error),
      },
    );
  }

  /** Sends what is new. */
  async send(items: HistoryItem[], request: CodexRequest, effort: string | undefined): Promise<void> {
    const { conversation } = this;
    // It has ended, and said why.
    if (!conversation) return;
    const lastInput = this.input;
    this.input = JSON.stringify(request.input);
    this.seen.push(...items.map(itemKey));
    if (this.turnId === null) {
      if (items.length > 0) await conversation.request("thread/inject_items", { items });
      if (!this.conversation) return;
      const { input, outputSchema } = request;
      const { turn } = turnSchema.parse(await conversation.request("turn/start", { input, effort, outputSchema }));
      // Stopped before Codex had said which turn to stop.
      if (!this.conversation) await conversation.request("turn/interrupt", { turnId: turn.id });
      return;
    }
    // Codex reads it together with the results, so it has to be there first.
    if (this.input !== lastInput) {
      await conversation.request("turn/steer", { expectedTurnId: this.turnId, input: request.input });
    }
    this.unanswered = [];
    for (const item of items) {
      if (item.type === "function_call_output") this.call(item.call_id).resolve(item.output);
    }
  }

  fail(error: unknown): void {
    this.output?.error(error);
    this.output = null;
    this.end();
  }

  end(): void {
    this.onEnd();
    const { conversation, turnId } = this;
    this.conversation = null;
    if (!conversation) return;
    const stopTurn = turnId === null ? Promise.resolve() : conversation.request("turn/interrupt", { turnId });
    // Nobody waits for these. The first fails for a turn that is already over, and both when Codex has stopped.
    void stopTurn.catch(() => undefined).then(() => conversation.end()).catch(() => undefined);
  }

  private call(callId: string): PromiseWithResolvers<string> {
    const call = this.calls.get(callId) ?? Promise.withResolvers<string>();
    this.calls.set(callId, call);
    return call;
  }

  private notify(method: string, params: unknown): void {
    const { data } = notificationSchema.safeParse({ method, params });
    if (!data) return;
    if (!this.output) {
      // Codex gave up on results that it waited for.
      if (data.method === "turn/completed") this.end();
      return;
    }
    switch (data.method) {
      case "turn/started":
        this.turnId = data.params.turn.id;
        return;
      case "item/agentMessage/delta":
        this.write(this.output, data.params.itemId, data.params.delta);
        return;
      case "rawResponseItem/completed": {
        const { name, call_id: toolCallId, arguments: input } = data.params.item;
        const key = itemKey(toolCall(name, toolCallId, input));
        // Codex also lists the calls of the chat so far.
        if (this.seen.includes(key)) return;
        this.endText(this.output);
        this.seen.push(key);
        this.unanswered.push(toolCallId);
        this.output.enqueue({ type: "tool-call", toolCallId, toolName: name, input });
        return;
      }
      case "rawResponse/completed":
        this.usage = data.params.usage;
        this.inputTokens = this.usage?.inputTokens ?? this.inputTokens;
        if (this.unanswered.length > 0) this.finish(this.output, "tool-calls");
        return;
      case "turn/completed": {
        const { status, error } = data.params.turn;
        this.turnId = null;
        if (status === "completed") this.finish(this.output, "stop");
        else this.fail(status === "failed" ? toCodexError(error) : new CodexError("Codex stopped before the answer was finished."));
      }
    }
  }

  private write(output: Output, id: string, delta: string): void {
    if (this.text?.id !== id) {
      this.endText(output);
      this.text = { id, content: "" };
      output.enqueue({ type: "text-start", id });
    }
    this.text.content += delta;
    output.enqueue({ type: "text-delta", id, delta });
  }

  private endText(output: Output): void {
    if (!this.text) return;
    const { id, content } = this.text;
    this.text = null;
    output.enqueue({ type: "text-end", id });
    if (content.trim()) this.seen.push(itemKey(textMessage("assistant", content)));
  }

  private finish(output: Output, unified: "stop" | "tool-calls"): void {
    this.endText(output);
    output.enqueue({ type: "finish", finishReason: { unified, raw: undefined }, usage: toUsage(this.usage) });
    output.close();
    this.output = null;
  }
}

/** Lets the AI SDK talk to Codex as to any other model. */
export class CodexChat {
  /** The one used last is at the end. */
  private threads: CodexThread[] = [];

  constructor(private readonly server: CodexAppServer) {}

  model(modelId: string): CodexModel {
    return {
      specificationVersion: "v4",
      provider: "codex",
      modelId,
      supportedUrls: {},
      doStream: async (options) => ({ stream: this.answer(modelId, options).stream }),
      doGenerate: (options) => this.generate(modelId, options),
    };
  }

  private answer(modelId: string, options: CallOptions) {
    const { abortSignal, providerOptions } = options;
    const effort = providerOptions?.codex?.effort?.toString();
    let thread: CodexThread | undefined;
    const end = () => thread?.end();
    const stream = new ReadableStream<StreamPart>({
      start: async (output) => {
        try {
          abortSignal?.throwIfAborted();
          const request = readRequest(options);
          const settings = JSON.stringify([modelId, effort, request.instructions, request.tools]);
          output.enqueue({ type: "stream-start", warnings: [] });
          const open = this.threads.findLast((each) => each.settings === settings && each.newItems(request));
          const items = open?.newItems(request) ?? request.history;
          thread = open ?? new CodexThread(this.server, settings, () => this.forget(thread));
          thread.claim(output);
          abortSignal?.addEventListener("abort", () => thread?.fail(abortSignal.reason), { once: true });
          this.keep(thread);
          if (!open) await thread.start(modelId, request);
          abortSignal?.throwIfAborted();
          await thread.send(items, request, effort);
        } catch (error) {
          // Does nothing if the thread has already passed an error on.
          output.error(error);
          end();
        }
      },
      cancel: end,
    });
    return { stream, end };
  }

  /** For one question with one answer, such as what a recording says. */
  private async generate(modelId: string, options: CallOptions): Promise<Awaited<ReturnType<CodexModel["doGenerate"]>>> {
    const { stream, end } = this.answer(modelId, options);
    let text = "";
    try {
      for await (const part of stream) {
        if (part.type === "text-delta") text += part.delta;
        if (part.type === "finish") {
          return { content: [{ type: "text", text }], finishReason: part.finishReason, usage: part.usage, warnings: [] };
        }
      }
      throw new CodexError("Codex gave no answer.");
    } finally {
      end();
    }
  }

  private keep(thread: CodexThread): void {
    this.forget(thread);
    this.threads.push(thread);
    if (this.threads.length > MAX_THREADS) this.threads.find(({ isWorking }) => !isWorking)?.end();
  }

  private forget(thread: CodexThread | undefined): void {
    this.threads = this.threads.filter((each) => each !== thread);
  }
}
