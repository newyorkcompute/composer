import { describe, expect, it, vi } from "vitest";

import { createMusicProviderRegistry } from "./music-provider-registry";

describe("MusicProviderRegistry", () => {
  const settings = { resolveApiKey: vi.fn() } as never;
  const finetuneSelection = { resolveForGeneration: vi.fn() } as never;

  it("returns the ElevenLabs provider by default", () => {
    const registry = createMusicProviderRegistry({
      elevenLabsSettings: settings,
      finetuneSelection,
    });
    const active = registry.getActive();
    expect(active.id).toBe("elevenlabs");
    expect(active.capabilities.compositionPlan).toBe(true);
    expect(registry.list()).toHaveLength(1);
  });

  it("registers Lyria when Gemini settings are provided", () => {
    const registry = createMusicProviderRegistry({
      elevenLabsSettings: settings,
      finetuneSelection,
      geminiSettings: { resolveApiKey: vi.fn() } as never,
    });
    expect(registry.list().map((provider) => provider.id)).toEqual([
      "elevenlabs",
      "lyria",
    ]);
    registry.setActiveProviderId("lyria");
    expect(registry.getActive().id).toBe("lyria");
  });

  it("rejects activating an unregistered provider", () => {
    const registry = createMusicProviderRegistry({
      elevenLabsSettings: settings,
      finetuneSelection,
    });
    expect(() => registry.setActiveProviderId("lyria")).toThrow(
      /not registered/,
    );
  });
});
