import { typicalMessageUsd } from "@composer/assistant/chat-prices";

export const CHAT_COST_LEVELS = [1, 2, 3] as const;

/** 1 is under a cent a message, 3 is ten cents or more. Null for a model that was not measured. */
export function chatCostLevel(modelId: string): (typeof CHAT_COST_LEVELS)[number] | null {
  const usd = typicalMessageUsd(modelId);
  if (usd === null) return null;
  if (usd < 0.01) return 1;
  return usd < 0.1 ? 2 : 3;
}

/** What a message usually costs, in words. A credit is a cent. */
export function chatCostText(modelId: string, { inCredits }: { inCredits: boolean }): string | null {
  const usd = typicalMessageUsd(modelId);
  if (usd === null) return null;
  const isTiny = usd < 0.01;
  const amount = inCredits
    ? isTiny ? "Less than 1 credit" : `About ${Math.round(usd * 100)} credits`
    : isTiny ? "Less than $0.01" : `About $${usd.toFixed(2)}`;
  return `${amount} a message, more in long chats`;
}
