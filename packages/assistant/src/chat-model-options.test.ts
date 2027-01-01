import { describe, expect, it } from "vitest";

import { chatModelOptions } from "./chat-model-options";

describe("chatModelOptions", () => {
  it("sets the effort where each provider reads it", () => {
    expect(chatModelOptions("openai", "high").providerOptions).toEqual({
      openai: {
        store: false,
        reasoningEffort: "high",
        reasoningSummary: null,
        promptCacheOptions: { mode: "explicit" },
      },
    });
    expect(chatModelOptions("anthropic", "high").providerOptions).toMatchObject({
      anthropic: { effort: "high", thinking: { type: "adaptive" } },
    });
    expect(chatModelOptions("gemini", "high").providerOptions).toEqual({
      google: { thinkingConfig: { thinkingLevel: "high" } },
    });
  });

  it("sends none to a model that may not take one", () => {
    expect(chatModelOptions("openai", null).providerOptions).toEqual({ openai: { store: false } });
    expect(chatModelOptions("anthropic", null).providerOptions?.anthropic).not.toHaveProperty(
      "effort",
    );
    expect(chatModelOptions("gemini", null)).toEqual({});
  });
});
