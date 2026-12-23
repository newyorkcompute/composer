import { afterEach, describe, expect, it, vi } from "vitest";

import type { AgentStreamRequest } from "@composer/desktop/shared/agent-chat";
import { buildCompactProjectContext } from "@/lib/agent/context";
import { DEMO_PROJECT } from "@/lib/project/demo";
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

describe("AgentService", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("describes ElevenLabs plan and stem tools by default", () => {
    expect(buildAgentSystemPrompt()).toContain("ElevenLabs");
    expect(buildAgentSystemPrompt()).toContain("draftCompositionPlan");
    expect(buildAgentSystemPrompt()).not.toContain("Google Lyria");
  });

  it.each(["elevenlabs", "lyria"] as const)("prefers audio over MIDI with %s", (id) => {
    expect(buildAgentSystemPrompt(id)).toContain("Audio comes first.");
  });

  it("tells the agent to avoid ElevenLabs-only tools when Lyria is active", () => {
    const prompt = buildAgentSystemPrompt("lyria");
    expect(prompt).toContain("Google Lyria");
    expect(prompt).toContain("Do not call draftCompositionPlan");
    expect(prompt).not.toContain("MUSIC_PROVIDER_GUIDANCE");
  });

  it("sends the active music provider guidance on stream", async () => {
    const streamText = vi.fn().mockReturnValue({
      toUIMessageStream: async function* () {
        yield { type: "text-delta", id: "m2", delta: "hi" };
      },
    });
    const service = new AgentService({
      resolveConfig: async () => ({
        apiKey: "sk-live",
        baseURL: "https://api.openai.com/v1",
        model: "gpt-5.4-mini",
      }),
      getActiveMusicProviderId: () => "lyria",
      streamText,
    });

    await service.stream(baseRequest, { send: vi.fn() });

    const { tools } = streamText.mock.calls[0]![0];
    // Strict tools would make the model fill in every optional input.
    expect(tools.generateAudio.strict).toBe(false);

    expect(streamText).toHaveBeenCalledWith(
      expect.objectContaining({
        system: expect.stringContaining("Google Lyria"),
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
      const streamText = vi.fn().mockReturnValue({
        toUIMessageStream: async function* () {},
      });
      const service = new AgentService({
        resolveConfig: async () => ({
          apiKey: "sk-live",
          baseURL: "https://api.openai.com/v1",
          model: "gpt-5.4-mini",
        }),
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
      return tools.generateMidiDrums !== undefined;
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

  it("reports configured status from injected resolver", async () => {
    const service = new AgentService({
      getStatus: async () => ({ configured: true }),
    });

    await expect(service.isConfigured()).resolves.toBe(true);
  });

  it("throws when streaming without configuration", async () => {
    const service = new AgentService({
      resolveConfig: async () => null,
    });

    await expect(
      service.stream(baseRequest, { send: vi.fn() }),
    ).rejects.toBeInstanceOf(AgentNotConfiguredError);
  });

  it("uses resolved config per stream without restart", async () => {
    let configured = false;
    const streamText = vi.fn().mockReturnValue({
      toUIMessageStream: async function* () {
        yield { type: "text-delta", id: "m2", delta: "hi" };
      },
    });
    const service = new AgentService({
      resolveConfig: async () =>
        configured
          ? {
              apiKey: "sk-live",
              baseURL: "https://api.openai.com/v1",
              model: "gpt-5.4-mini",
            }
          : null,
      getStatus: async () => ({ configured }),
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

  it("redacts API keys from stream errors", async () => {
    const streamText = vi.fn().mockImplementation(() => {
      throw new Error("Authorization Bearer sk-super-secret failed");
    });
    const send = vi.fn();
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    const service = new AgentService({
      resolveConfig: async () => ({
        apiKey: "sk-super-secret",
        baseURL: "https://api.openai.com/v1",
        model: "gpt-5.4-mini",
      }),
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
      toUIMessageStream: async function* () {
        yield { type: "text-delta", id: "m2", delta: "hi" };
        await new Promise<void>((resolve, reject) => {
          const onAbort = () =>
            reject(Object.assign(new Error("aborted"), { name: "AbortError" }));
          if (abortSignal.aborted) {
            onAbort();
            return;
          }
          abortSignal.addEventListener("abort", onAbort, { once: true });
        });
      },
    }));
    const send = vi.fn();
    const service = new AgentService({
      resolveConfig: async () => ({
        apiKey: "sk-live",
        baseURL: "https://api.openai.com/v1",
        model: "gpt-5.4-mini",
      }),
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
