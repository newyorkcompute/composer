import { beforeEach, describe, expect, it, vi } from "vitest";

import { AGENT_TOOL_DEFINITIONS, type AgentToolCallName } from "@composer/assistant/agent-tools";
import { DEMO_PROJECT } from "@composer/song/demo";
import { createInitialStore } from "@composer/song/store";
import { BARS_NOT_NAMED } from "./bars-not-named";
import { executeChatTool } from "./chat-tools";

const PART = { part: "Synth", name: "Synth", prompt: "a synth" };

describe("where the chat puts something, when it names no bars", () => {
  beforeEach(() => {
    const providers = { activeProviderId: "elevenlabs", configuredProviderIds: ["elevenlabs", "lyria"] };
    vi.stubGlobal("window", { composer: { settings: { getMusicProvider: async () => providers } } });
    return () => vi.unstubAllGlobals();
  });

  it.each<[AgentToolCallName, object]>([
    ["addLayer", { ...PART, otherParts: "the drums" }],
    ["generateAudio", PART],
    ["generateAudio", { ...PART, songLengthSeconds: 60 }],
    ["writeMidi", { ...PART, instrument: "piano", notes: "C4@0:1 v90" }],
    ["inpaintAudioSelection", { ...PART, clipId: "clip-audio" }],
    ["generateAudioFromPlan", { ...PART, compositionPlan: { chunks: [{ text: "[Intro]", durationMs: 5000, positiveStyles: ["ambient"] }] } }],
  ])("%s asks for them instead of taking the selected ones", async (name, input) => {
    const dispatch = vi.fn();
    const project = { ...DEMO_PROJECT, selection: { ...DEMO_PROJECT.selection, barRange: { startBar: 8, endBar: 16 } } };
    const deps = { getStore: () => createInitialStore(project), dispatch, getProjectGeneration: () => 0 };
    const { inputSchema } = AGENT_TOOL_DEFINITIONS[name];
    expect(inputSchema.safeParse({ ...input, startBar: 0, barRange: { startBar: 0, endBar: 4 } }).success).toBe(true);
    expect(inputSchema.safeParse(input).success).toBe(false);
    expect(await executeChatTool(name, input, deps)).toEqual(BARS_NOT_NAMED);
    expect(dispatch).not.toHaveBeenCalled();
  });
});
