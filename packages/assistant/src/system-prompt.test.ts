import { describe, expect, it } from "vitest";

import { buildAgentSystemPrompt } from "./system-prompt";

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
    ["acemusic", ["inpaintAudioSelection", "addLayer", "draftCompositionPlan"]],
    ["mureka", ["inpaintAudioSelection", "addLayer", "draftCompositionPlan"]],
  ] as const)("says which key is missing with only %s", (id, tools) => {
    const prompt = buildAgentSystemPrompt({
      activeProviderId: id,
      configuredProviderIds: [id],
    });
    for (const tool of tools) expect(prompt).toContain(`Do not call ${tool}`);
    expect(prompt).toContain("use separateAudioStems");
    expect(prompt).toContain("Settings → API keys");
  });

  it("gives the price in credits, and offers no edits, where credits pay for ElevenLabs", () => {
    const status = { activeProviderId: "elevenlabs", configuredProviderIds: both } as const;
    const onCredits = buildAgentSystemPrompt({ ...status, newSongsOnlyIds: ["elevenlabs"] });
    expect(onCredits).toContain("15 credits per minute");
    expect(onCredits).toContain("unless the rules for the active music provider tell you to say the price first");
    expect(onCredits).toContain("How to write prompts for ElevenLabs");
    expect(onCredits).toContain("Do not call draftCompositionPlan");
    expect(onCredits).not.toContain("can be edited with inpaintAudioSelection as many times");
    expect(buildAgentSystemPrompt(status)).not.toContain("15 credits");
  });

  it("changes a take only where a saved key can", () => {
    const promptWith = (configuredProviderIds: ("acemusic" | "lyria")[]) =>
      buildAgentSystemPrompt({ activeProviderId: "acemusic", configuredProviderIds });
    expect(promptWith(["acemusic"])).not.toContain("use inpaintAudioSelection over the whole clip");
    expect(promptWith(["acemusic", "lyria"])).toContain("use inpaintAudioSelection over the whole clip");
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
