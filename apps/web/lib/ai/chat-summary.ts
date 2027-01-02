import "server-only";
import { createHash } from "node:crypto";
import { generateText, type LanguageModel } from "ai";

import type { CreditChatProviderId } from "@composer/assistant/chat-models";
import { chatUsd } from "@composer/assistant/chat-prices";
import { CHAT_SUMMARY_MODELS, chatSummaryOptions, type ChatSummaryPrompt } from "@composer/assistant/chat-summary";

import { GATEWAY_PROVIDERS, gatewayModelId, highestUsd } from "./chat-gateway";
import { mostTokens } from "./chat-input";
import { KeptReply } from "./kept-reply";
import { meter } from "./metering";
import { logAiFailure, Refusal } from "./refusal";

/** A chat goes on without a summary that takes longer. */
const SUMMARY_TIMEOUT_MS = 60_000;

/**
 * Has a small model shorten a chat, as a paid request of its own. Null if that isn't possible: the chat can go
 * on without it, and the credits may still reach for the answer itself.
 */
export async function summarizeOnCredits(
  prompt: ChatSummaryPrompt,
  { request, accountId, providerId, modelFor, outOfTime }: {
    request: Request;
    accountId: string;
    providerId: CreditChatProviderId;
    modelFor: (gatewayId: string) => LanguageModel;
    outOfTime: AbortSignal;
  },
): Promise<string | null> {
  const modelId = CHAT_SUMMARY_MODELS[providerId];
  // The balance can reach for the summary and not for the answer. Asking again then doesn't pay for it twice.
  const asked = createHash("sha256").update(JSON.stringify([modelId, prompt])).digest("hex");
  const kept = new KeptReply("summary", accountId, asked);
  const sameSummary = await kept.readText();
  if (sameSummary) return sameSummary;

  const mostUsd = highestUsd(modelId, mostTokens(prompt.instructions + prompt.prompt), prompt.maxOutputTokens);
  const metered = await meter(request, accountId, {
    kind: "chat",
    provider: providerId,
    model: modelId,
    leastUsd: mostUsd,
    mostUsd,
  }).catch((error: unknown) => {
    if (error instanceof Refusal) return null;
    throw error;
  });
  if (!metered) return null;

  const abortSignal = AbortSignal.any([outOfTime, AbortSignal.timeout(SUMMARY_TIMEOUT_MS)]);
  try {
    const { text, finishReason, usage } = await generateText({
      ...prompt,
      model: modelFor(gatewayModelId(providerId, modelId)),
      providerOptions: {
        ...chatSummaryOptions(providerId).providerOptions,
        // Another company that runs the same model can charge more for it.
        gateway: { only: [GATEWAY_PROVIDERS[providerId]] },
      },
      abortSignal,
    });
    const succeeded = finishReason === "stop" && text.trim() !== "";
    const { inputTokens, outputTokens, inputTokenDetails } = usage;
    await metered.settle({
      succeeded,
      usd: chatUsd(modelId, usage) ?? mostUsd,
      usage: { inputTokens, outputTokens, cachedTokens: inputTokenDetails.cacheReadTokens },
    });
    if (!succeeded) return null;
    await kept.keepText(text);
    return text;
  } catch (error) {
    await logAiFailure(`Shortening a chat with ${modelId} failed`, error);
    // Nobody says what one cost that we cut off.
    await metered.settle({ succeeded: false, usd: abortSignal.aborted ? mostUsd : 0 });
    return null;
  }
}
