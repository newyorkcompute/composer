import type { streamText } from "ai";

import type { ChatEffort, ChatProviderId } from "./chat-models";

type ProviderOptions = Parameters<typeof streamText>[0]["providerOptions"];

export interface ChatModelOptions {
  providerOptions?: ProviderOptions;
  /**
   * Goes on the end of a stretch that later requests repeat, so the provider stores
   * it and rereads it cheaply. Gemini needs no mark. Claude and OpenAI take
   * four per request.
   */
  cachePoint?: ProviderOptions;
  /** The same for the instructions and tools, where the provider can keep them for longer. */
  instructionsCachePoint?: ProviderOptions;
  /**
   * How to hold a tool back while the list of tools stays the same. The list comes first in a
   * request, so a change to it makes the provider charge the whole chat as new. Missing where that
   * can't be done, and then the tool is left out of the list.
   */
  holdBackTool?: "allow-list" | "add-later";
}

/** How chat uses each provider's own settings. No effort means that the model may not take one, or other newer settings. */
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
            ...(effort && {
              reasoningEffort: effort,
              reasoningSummary: null,
              // Otherwise it also stores the project at the end, which the next request never repeats.
              promptCacheOptions: { mode: "explicit" },
            }),
          },
        },
        cachePoint: { openai: { promptCacheBreakpoint: { mode: "explicit" } } },
        ...(effort && { holdBackTool: "allow-list" }),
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
        // Five minutes is soon over for someone who listens to their song.
        instructionsCachePoint: { anthropic: { cacheControl: { type: "ephemeral", ttl: "1h" } } },
        ...(effort && { holdBackTool: "add-later" }),
      };
    case "gemini":
      return effort
        ? { providerOptions: { google: { thinkingConfig: { thinkingLevel: effort } } } }
        : {};
    // It keeps the chat itself, so it needs no marks.
    case "codex":
      return effort ? { providerOptions: { codex: { effort } } } : {};
  }
}
