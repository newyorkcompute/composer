import { z } from "zod";

/** One paid request, reported as it is billed. */
export interface AiSpend {
  kind: "chat" | "music";
  /** At list price, or null where the service publishes none. */
  usd: number | null;
}

export type ReportSpend = (spend: AiSpend) => void;

/** What a song's chat, and the music made for it, have cost. Saved with the chat. */
export const sessionCostSchema = z.object({
  chatUsd: z.number().nonnegative(),
  musicUsd: z.number().nonnegative(),
  /** Whether some requests are missing because they have no known price. */
  hasUnpriced: z.boolean(),
});

export type SessionCost = z.infer<typeof sessionCostSchema>;

export const NO_COST: SessionCost = { chatUsd: 0, musicUsd: 0, hasUnpriced: false };

export function addSpend(cost: SessionCost, { kind, usd }: AiSpend): SessionCost {
  if (usd === null) return { ...cost, hasUnpriced: true };
  const key = kind === "chat" ? "chatUsd" : "musicUsd";
  return { ...cost, [key]: cost[key] + usd };
}

export function hasCost({ chatUsd, musicUsd, hasUnpriced }: SessionCost): boolean {
  return chatUsd + musicUsd > 0 || hasUnpriced;
}

export function formatUsd(usd: number): string {
  return usd > 0 && usd < 0.01 ? "<$0.01" : `$${usd.toFixed(2)}`;
}
