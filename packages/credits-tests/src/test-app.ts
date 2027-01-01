import { Chat } from "@ai-sdk/react";
import { lastAssistantMessageIsCompleteWithToolCalls, type UIMessage } from "ai";
import { vi } from "vitest";

import type { MusicProviderId } from "@composer/ai-music/music-provider";
import type { ChatModelChoice } from "@composer/assistant/chat-models";
import { parseAgentStreamRequest, type AgentStreamRequest } from "@composer/assistant/chat-request";
import { SAMPLE_CONTEXT } from "@composer/assistant/sample-context.test-helpers";
import { AgentService } from "@composer/desktop/main/agent-service";
import { ChatProviderService } from "@composer/desktop/main/chat-provider-service";
import { ComposerCredits } from "@composer/desktop/main/composer-credits";
import { DictationService } from "@composer/desktop/main/dictation-service";
import { MusicProviderRegistry } from "@composer/desktop/main/music-providers";
import { withoutCutOffStep } from "@composer/desktop/renderer/lib/agent/chat-retry";
import { IpcChatTransport } from "@composer/desktop/renderer/lib/agent/ipc-transport";
import type { AgentChunkEnvelope } from "@composer/desktop/shared/agent-chat";
import type { AiPayment } from "@composer/desktop/shared/credits";
import type { ComposerDesktopApi } from "@composer/desktop/shared/ipc";

import { server, SERVER_URL } from "./server";

/** A choice that the app keeps in a file. */
function choice<T>() {
  let value: T | undefined;
  return { get: async () => value, set: async (next: T) => void (value = next) };
}

const noKey = {
  getStatus: async () => ({ configured: false, model: "gpt-6.2-sol", customBaseUrl: false }),
  resolveApiKey: async (): Promise<never> => {
    throw new Error("Credits pay, so nothing may ask for a key.");
  },
};

/** What a tool returns, by name. */
export type Tools = Record<string, (input: unknown) => unknown>;

/** The parts of the desktop app that every request to our server goes through, from the chat's window to the network. */
export class TestApp {
  /** What the app sent to our server. */
  readonly sent: Request[] = [];
  readonly dictation: DictationService;
  readonly music: MusicProviderRegistry;
  readonly chat: Chat<UIMessage>;
  /** Loses the connection after this many more pieces of an answer. */
  loseConnectionAfter: number | null = null;
  context = SAMPLE_CONTEXT;

  private readonly models: ChatProviderService;
  private readonly musicChoice = choice<MusicProviderId>();
  private readonly credits: ComposerCredits;
  private readonly listeners = new Set<(envelope: AgentChunkEnvelope) => void>();

  constructor(tools: Tools = {}) {
    const credits = new ComposerCredits({
      account: {
        serverUrl: SERVER_URL,
        getStatus: async () => ({ isAvailable: true, email: "ana@example.com" }),
        getAccessToken: async () => server.account,
        onChange: () => () => undefined,
      },
      selection: choice<AiPayment>(),
      onChange: () => undefined,
      fetch: (input, init) => this.send(new Request(input, init)),
    });
    this.credits = credits;
    const keys = { openAi: noKey, gemini: noKey, anthropic: noKey } as never;
    this.models = new ChatProviderService({ ...(keys as object), selection: choice(), credits } as never);
    this.dictation = new DictationService({ ...(keys as object), chatProvider: this.models, credits } as never);
    this.music = new MusicProviderRegistry({
      elevenLabsSettings: noKey,
      geminiSettings: noKey,
      aceMusicSettings: noKey,
      murekaSettings: noKey,
      finetuneSelection: {},
      selection: this.musicChoice,
      credits,
    } as never);
    const agent = new AgentService({
      chatProvider: this.models,
      credits,
      getMusicProviders: () => this.music.getStatus(),
    });

    // Electron copies whatever goes between the window and the main process.
    const agentApi: Pick<ComposerDesktopApi["agent"], "stream" | "abort" | "onChunk"> = {
      stream: (request: AgentStreamRequest) =>
        agent.stream(parseAgentStreamRequest(structuredClone(request)), {
          send: (envelope) => this.listeners.forEach((listener) => listener(structuredClone(envelope))),
        }),
      abort: async (requestId) => agent.abort(requestId),
      onChunk: (listener) => {
        this.listeners.add(listener);
        return () => this.listeners.delete(listener);
      },
    };
    vi.stubGlobal(
      "window",
      Object.assign(new EventTarget(), { composer: { agent: agentApi }, setTimeout, clearTimeout }),
    );

    this.chat = new Chat({
      transport: new IpcChatTransport({ getContext: () => this.context }),
      sendAutomaticallyWhen: lastAssistantMessageIsCompleteWithToolCalls,
      onToolCall: ({ toolCall: { toolName: tool, toolCallId, input } }) => {
        const run = tools[tool];
        try {
          if (!run) throw new Error(`No ${tool} here.`);
          void this.chat.addToolOutput({ tool, toolCallId, output: run(input) as never });
        } catch (error) {
          void this.chat.addToolOutput({ state: "output-error", tool, toolCallId, errorText: (error as Error).message });
        }
      },
    });
  }

  pickModel = (model: ChatModelChoice) => this.models.select(model);

  /** The app only offers ElevenLabs once our server has said that credits pay for it. */
  async pickMusic(id: MusicProviderId): Promise<void> {
    await this.credits.getStatus();
    await vi.waitFor(async () => {
      if (!(await this.credits.elevenLabsClient())) throw new Error("Not yet");
    });
    await this.musicChoice.set(id);
  }

  /** Sends a message, and waits until the model has nothing more to do. */
  async ask(text: string, files: { type: "file"; mediaType: string; url: string }[] = []): Promise<UIMessage> {
    await this.chat.sendMessage({ role: "user", parts: [...files, { type: "text", text }] });
    return this.settled();
  }

  /** Goes on with a reply that failed, as the app's Continue button does. */
  async resume(): Promise<UIMessage> {
    this.chat.messages = withoutCutOffStep(this.chat.messages);
    await this.chat.sendMessage();
    return this.settled();
  }

  /** A reply with tools takes several requests, and the chat is ready for a moment between them. */
  private async settled(): Promise<UIMessage> {
    await vi.waitFor(
      () => {
        const last = this.chat.messages.at(-1)!;
        const goesOn = lastAssistantMessageIsCompleteWithToolCalls({ messages: this.chat.messages });
        const isDone = this.chat.status === "error" || (this.chat.status === "ready" && !goesOn);
        if (!isDone || !last) throw new Error(`The chat is still ${this.chat.status}`);
      },
      { timeout: 10_000, interval: 5 },
    );
    if (this.chat.error) throw this.chat.error;
    return this.chat.messages.at(-1)!;
  }

  private async send(request: Request): Promise<Response> {
    this.sent.push(request.clone());
    const response = await server.answer(request);
    const left = this.loseConnectionAfter;
    if (left === null || request.method !== "POST" || !response.ok) return response;
    this.loseConnectionAfter = null;
    let pieces = 0;
    return new Response(
      response.body!.pipeThrough(
        new TransformStream({
          transform(piece, controller) {
            if (pieces++ >= left) controller.error(Object.assign(new Error("read ECONNRESET"), { code: "ECONNRESET" }));
            else controller.enqueue(piece);
          },
        }),
      ),
      response,
    );
  }
}
