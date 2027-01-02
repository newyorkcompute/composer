import "server-only";

import type { CreditChatProviderId } from "@composer/assistant/chat-models";
import { chatUsd } from "@composer/assistant/chat-prices";

/** The names of the services at Vercel's AI Gateway. */
export const GATEWAY_PROVIDERS: Record<CreditChatProviderId, string> = {
  openai: "openai",
  anthropic: "anthropic",
  gemini: "google",
};

/** The Gateway writes versions with a dot: `claude-opus-5.6`. */
export const gatewayModelId = (providerId: CreditChatProviderId, modelId: string) =>
  `${GATEWAY_PROVIDERS[providerId]}/${modelId.replace(/(\d)-(\d)/, "$1.$2")}`;

/** The highest price of a request: nothing in it has been read before, and all of it gets stored. */
export function highestUsd(modelId: string, inputTokens: number, outputTokens: number): number {
  const usd = chatUsd(modelId, {
    inputTokens,
    outputTokens,
    inputTokenDetails: {
      noCacheTokens: 0,
      cacheReadTokens: 0,
      cacheWriteTokens: inputTokens,
    },
  });
  if (usd === null) throw new Error(`No price is known for ${modelId}.`);
  return usd;
}
