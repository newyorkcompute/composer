import { typicalMessageUsd } from "@composer/assistant/chat-prices";

/** What a message usually costs, such as "4 credits" or "$0.04". Null for a model that was not measured. */
export function chatRate(modelId: string, { inCredits }: { inCredits: boolean }): string | null {
  const usd = typicalMessageUsd(modelId);
  if (usd === null) return null;
  if (usd < 0.01) return inCredits ? "Under 1 credit" : "Under $0.01";
  if (!inCredits) return `$${usd.toFixed(2)}`;
  // A credit is a cent.
  const credits = Math.round(usd * 100);
  return `${credits} ${credits === 1 ? "credit" : "credits"}`;
}
