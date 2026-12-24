import { describe, expect, it } from "vitest";

import { buildCompactProjectContext } from "@/lib/agent/context";
import { DEMO_PROJECT } from "@composer/song/demo";
import {
  agentContextRefSchema,
  parseAgentStreamRequest,
} from "@composer/desktop/shared/agent-chat";

describe("parseAgentStreamRequest", () => {
  const validContext = buildCompactProjectContext(DEMO_PROJECT);

  it("accepts a valid request", () => {
    const request = parseAgentStreamRequest({
      requestId: "req-1",
      chatId: "chat-1",
      messages: [{ id: "m1", role: "user", parts: [{ type: "text", text: "hi" }] }],
      context: validContext,
      contextRefs: [
        {
          kind: "track",
          trackId: "trk-drums",
          name: "Drums",
          trackKind: "midi",
        },
      ],
    });
    expect(request.requestId).toBe("req-1");
  });

  it("rejects malformed context", () => {
    expect(() =>
      parseAgentStreamRequest({
        requestId: "req-1",
        chatId: "chat-1",
        messages: [{ id: "m1", role: "user", parts: [] }],
        context: { name: "bad" },
      }),
    ).toThrow(/Invalid agent request/);
  });

  it("rejects oversized context refs", () => {
    const refs = Array.from({ length: 65 }, (_, index) => ({
      kind: "track" as const,
      trackId: `trk-${index}`,
      name: `Track ${index}`,
      trackKind: "midi" as const,
    }));
    expect(() =>
      parseAgentStreamRequest({
        requestId: "req-1",
        chatId: "chat-1",
        messages: [{ id: "m1", role: "user", parts: [] }],
        context: validContext,
        contextRefs: refs,
      }),
    ).toThrow(/Invalid agent request/);
  });

  it("rejects inverted bar range refs", () => {
    const parsed = agentContextRefSchema.safeParse({
      kind: "barRange",
      startBar: 8,
      endBar: 8,
    });
    expect(parsed.success).toBe(false);
  });

  it("rejects inverted clip beat spans", () => {
    const parsed = agentContextRefSchema.safeParse({
      kind: "midiClip",
      clipId: "clip-1",
      trackId: "trk-1",
      trackName: "Track",
      name: "Clip",
      clipStartBeat: 8,
      clipEndBeat: 4,
      scopeStartBeat: 0,
      scopeEndBeat: 0,
    });
    expect(parsed.success).toBe(false);
  });

  it("rejects non-finite beats in clip refs", () => {
    const parsed = agentContextRefSchema.safeParse({
      kind: "midiClip",
      clipId: "clip-1",
      trackId: "trk-1",
      trackName: "Track",
      name: "Clip",
      clipStartBeat: 0,
      clipEndBeat: 4,
      scopeStartBeat: Infinity,
      scopeEndBeat: 4,
    });
    expect(parsed.success).toBe(false);
  });

  it("rejects prompt-like huge ref fields", () => {
    const parsed = agentContextRefSchema.safeParse({
      kind: "audioClip",
      clipId: "clip-1",
      trackId: "trk-1",
      trackName: "Track",
      name: "Clip",
      clipStartBeat: 0,
      clipEndBeat: 4,
      scopeStartBeat: 0,
      scopeEndBeat: 4,
      generationPrompt: "x".repeat(2500),
    });
    expect(parsed.success).toBe(false);
  });

  it("rejects non-strict context refs with extra fields", () => {
    const parsed = agentContextRefSchema.safeParse({
      kind: "track",
      trackId: "trk-drums",
      name: "Drums",
      trackKind: "midi",
      extra: "nope",
    });
    expect(parsed.success).toBe(false);
  });
});
