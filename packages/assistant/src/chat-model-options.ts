import type { streamText } from "ai";

import type { ChatEffort, ChatProviderId } from "./chat-models";

type ProviderOptions = Parameters<typeof streamText>[0]["providerOptions"];

export interface ChatModelOptions {
  providerOptions?: ProviderOptions;
  /**
   * Goes on the end of a stretch that later requests repeat, so the provider stores
   * it and rereads it cheaply. Gemini needs no mark. Claude takes four per request, and
   * OpenAI three.
   */
  cachePoint?: ProviderOptions;
}

/** How chat uses each provider's own settings. No effort means that the model may not take one. */
export function chatModelOptions(
  providerId: ChatProviderId,
  effort: ChatEffort | null,
): ChatModelOptions {
  switch (providerId) {
    case "openai":
      return {
        providerOptions: {
          openai: {
            // Otherwise OpenAI keeps each chat for a month. It hands us its thinking to send back instead.
            store: false,
            // With an effort, the SDK also asks for a summary of the thinking, which chat never shows.
            ...(effort && { reasoningEffort: effort, reasoningSummary: null }),
          },
        },
        cachePoint: { openai: { promptCacheBreakpoint: { mode: "explicit" } } },
      };
    case "anthropic":
      return {
        providerOptions: {
          anthropic: {
            ...(effort && { effort }),
            thinking: {
              type: "adaptive",
              // Claude can reject its earlier thinking once anything before it changes, and
              // the project snapshot does with every edit. This drops it instead.
              blockBinding: { prefixMismatchBehavior: "drop_block" },
            },
          },
        },
        cachePoint: { anthropic: { cacheControl: { type: "ephemeral" } } },
      };
    case "gemini":
      return effort
        ? { providerOptions: { google: { thinkingConfig: { thinkingLevel: effort } } } }
        : {};
  }
}
