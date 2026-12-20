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
