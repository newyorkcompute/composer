import { simulateReadableStream, type TextStreamPart, type ToolSet } from "ai";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { AgentStreamRequest } from "@composer/desktop/shared/agent-chat";
import { buildCompactProjectContext } from "@/lib/agent/context";
import { DEMO_PROJECT } from "@composer/song/demo";
import {
  AgentNotConfiguredError,
  AgentService,
  buildAgentSystemPrompt,
} from "./agent-service";

const baseRequest: AgentStreamRequest = {
  requestId: "req-1",
  chatId: "chat-1",
  messages: [
    {
      id: "m1",
      role: "user",
      parts: [{ type: "text", text: "hello" }],
    },
  ],
  context: buildCompactProjectContext(DEMO_PROJECT),
};

const textDelta = { type: "text-delta", id: "m2", text: "hi" } as const;

function streamResult(parts: TextStreamPart<ToolSet>[]) {
  return { stream: simulateReadableStream({ chunks: parts }) };
}

const chatModel = {
  model: "test-model",
  redact: (text: string) => text.replaceAll("sk-super-secret", "[REDACTED]"),
};
const chatProvider = {
  getStatus: async () => ({
    providerId: "openai" as const,
    modelId: "gpt-6.2-sol",
    effort: "medium" as const,
    configured: true,
    providers: [],
  }),
  resolveModel: async () => chatModel,
};

describe("AgentService", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe("music guidance", () => {
    const both = ["lyria", "elevenlabs"] as const;

    it.each(both)("covers every job with %s active and both keys", (activeProviderId) => {
      const prompt = buildAgentSystemPrompt({
        activeProviderId,
        configuredProviderIds: both,
      });
      expect(prompt).toContain("Audio comes first.");
      expect(prompt).not.toContain("MUSIC_PROVIDER_GUIDANCE");
      expect(prompt).not.toContain("Do not call");
      expect(prompt).toContain("use addLayer");
      expect(prompt).toContain("use separateAudioStems");
      expect(prompt).toContain("use draftCompositionPlan");
    });

    it.each([
      ["lyria", ["draftCompositionPlan"]],
      ["elevenlabs", ["addLayer"]],
    ] as const)("says which key is missing with only %s", (id, tools) => {
      const prompt = buildAgentSystemPrompt({
        activeProviderId: id,
        configuredProviderIds: [id],
      });
      for (const tool of tools) expect(prompt).toContain(`Do not call ${tool}`);
      expect(prompt).toContain("use separateAudioStems");
      expect(prompt).toContain("Settings → API keys");
    });

    it("explains how to write prompts for the active provider only", () => {
      const lyria = buildAgentSystemPrompt({
        activeProviderId: "lyria",
        configuredProviderIds: both,
      });
      expect(lyria).toContain("How to write prompts for Lyria");
      expect(lyria).not.toContain("How to write prompts for ElevenLabs");
      const elevenLabs = buildAgentSystemPrompt();
      expect(elevenLabs).toContain("How to write prompts for ElevenLabs");
      expect(elevenLabs).not.toContain("How to write prompts for Lyria");
    });
  });

  it("sends the active music provider guidance on stream", async () => {
    const streamText = vi.fn().mockReturnValue(streamResult([textDelta]));
    const service = new AgentService({
      chatProvider,
      getMusicProviders: async () => ({
        activeProviderId: "lyria",
        configuredProviderIds: ["lyria"],
      }),
      streamText,
    });

    await service.stream(baseRequest, { send: vi.fn() });

    const { tools } = streamText.mock.calls[0]![0];
    // Strict tools would make the model fill in every optional input.
    expect(tools.generateAudio.strict).toBe(false);

    expect(streamText).toHaveBeenCalledWith(
      expect.objectContaining({
        instructions: expect.objectContaining({
          content: expect.stringContaining("Google Lyria"),
        }),
      }),
    );
  });

  describe("MIDI tools", () => {
    const user = (text: string) => ({ role: "user", text }) as const;
    const assistant = (text: string) => ({ role: "assistant", text }) as const;

    async function offersMidi(
      turns: Array<{ role: "user" | "assistant"; text: string }>,
      selectedTrackIds: string[] = [],
    ) {
      const streamText = vi.fn().mockReturnValue(streamResult([]));
      const service = new AgentService({
        chatProvider,
        streamText,
      });
      await service.stream(
        {
          ...baseRequest,
          context: { ...baseRequest.context, selectedTrackIds },
          messages: turns.map(({ role, text }, index) => ({
            id: `m${index}`,
            role,
            parts: [{ type: "text" as const, text }],
          })),
        },
        { send: vi.fn() },
      );
      const { tools } = streamText.mock.calls[0]![0];
      expect(tools.generateAudio).toBeDefined();
      return tools.writeMidi !== undefined;
    }

    it("are held back for a plain request, so it becomes audio", async () => {
      expect(await offersMidi([user("Add four-on-the-floor drums")])).toBe(false);
      expect(
        await offersMidi([
          user("Add drums"),
          assistant("There is no MIDI track, so I made audio."),
          user("Edit bars 5 to 8 to be louder"),
          assistant("Done."),
          user("Make a catchy lead melody"),
        ]),
      ).toBe(false);
    });

    it.each(["Give me MIDI chords", "Write a drum pattern I can edit", "Show me the notes"])(
      "are offered for: %s",
      async (text) => {
        expect(await offersMidi([user(text)])).toBe(true);
      },
    );

    const offer = assistant("No music key is set. Want MIDI instead?");

    it("are offered once the user accepts an offer of MIDI", async () => {
      const accepted = [user("Add drums"), offer, user("Yes please")];
      expect(await offersMidi(accepted)).toBe(true);
      expect(
        await offersMidi([...accepted, assistant("Done."), user("Now a bassline")]),
      ).toBe(true);
    });

    it.each([
      ["the user declines", [user("Add drums"), offer, user("No, make a pad")]],
      [
        "the assistant only mentions MIDI",
        [user("Add drums"), assistant("I made audio, not MIDI."), user("OK, add a pad")],
      ],
      ["the user rules MIDI out", [user("Add drums, not MIDI")]],
    ])("are held back when %s", async (_when, turns) => {
      expect(await offersMidi(turns)).toBe(false);
    });

    it("are offered when a MIDI track is selected", async () => {
      const { id } = baseRequest.context.tracks.find(({ kind }) => kind === "midi")!;
      expect(await offersMidi([user("Continue this")], [id])).toBe(true);
    });
  });

  it("uses resolved config per stream without restart", async () => {
    let configured = false;
    const streamText = vi.fn().mockReturnValue(streamResult([textDelta]));
    const service = new AgentService({
      chatProvider: {
        ...chatProvider,
        resolveModel: async () => (configured ? chatModel : null),
      },
      streamText,
    });

    await expect(
      service.stream(baseRequest, { send: vi.fn() }),
    ).rejects.toBeInstanceOf(AgentNotConfiguredError);

    configured = true;
    const send = vi.fn();
    await service.stream(baseRequest, { send });

    expect(streamText).toHaveBeenCalledWith(
      expect.objectContaining({
        model: expect.anything(),
      }),
    );
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({ type: "done", requestId: "req-1" }),
    );
  });

  it("reports what a reply cost", async () => {
    const onSpend = vi.fn();
    const streamText = vi.fn().mockReturnValue(streamResult([textDelta]));
    const service = new AgentService({
      chatProvider: {
        ...chatProvider,
        resolveModel: async () => ({ ...chatModel, model: "gpt-6.2-sol" }),
      },
      onSpend,
      streamText,
    });
    await service.stream(baseRequest, { send: vi.fn() });

    streamText.mock.calls[0]![0].onEnd({
      usage: { inputTokens: 100_000, outputTokens: 1_000, inputTokenDetails: {} },
    });
    expect(onSpend).toHaveBeenCalledExactlyOnceWith({
      kind: "chat",
      usd: expect.closeTo(0.21),
    });
  });

  it("redacts API keys from stream errors", async () => {
    const streamText = vi.fn().mockImplementation(() => {
      throw new Error("Authorization Bearer sk-super-secret failed");
    });
    const send = vi.fn();
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    const service = new AgentService({
      chatProvider,
      streamText,
    });

    await service.stream(baseRequest, { send });

    expect(send).toHaveBeenCalledWith({
      requestId: "req-1",
      type: "error",
      message: expect.not.stringContaining("sk-super-secret"),
    });
    expect(consoleError).toHaveBeenCalledWith(
      "Composer agent stream failed:",
      expect.not.stringContaining("sk-super-secret"),
    );
  });

  it("sends done when the stream is aborted mid-turn", async () => {
    const streamText = vi.fn().mockImplementation(({ abortSignal }) => ({
      stream: new ReadableStream({
        start(controller) {
          controller.enqueue(textDelta);
          abortSignal.addEventListener(
            "abort",
            () => controller.error(new DOMException("aborted", "AbortError")),
            { once: true },
          );
        },
      }),
    }));
    const send = vi.fn();
    const service = new AgentService({
      chatProvider,
      streamText,
    });

    const streamPromise = service.stream(baseRequest, { send });
    await vi.waitFor(() => {
      expect(send).toHaveBeenCalled();
    });
    service.abort("req-1");
    await streamPromise;

    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({ type: "done", requestId: "req-1" }),
    );
  });
});
