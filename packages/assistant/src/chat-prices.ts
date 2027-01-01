import type { LanguageModelUsage } from "ai";
import { z } from "zod";

/** List prices in US dollars per million tokens. */
interface ChatPrice {
  input: number;
  cachedInput: number;
  output: number;
  /** A request with more input than `overTokens` pays this many times as much for all of it. */
  long?: { overTokens: number; input: number; output: number };
}

const OPENAI_LONG = { overTokens: 272_000, input: 2, output: 1.5 };

/**
 * Checked on 2026-12-25:
 * https://developers.openai.com/api/docs/pricing
 * https://platform.claude.com/docs/en/about-claude/pricing
 * https://aistudio.google.com/docs/pricing
 */
const CHAT_PRICES: Readonly<Partial<Record<string, ChatPrice>>> = {
  "gpt-6.2-sol": { input: 2, cachedInput: 0.1, output: 10, long: OPENAI_LONG },
  "gpt-6.3-astra": { input: 8, cachedInput: 0.4, output: 40, long: OPENAI_LONG },
  "gpt-6-luna": { input: 0.1, cachedInput: 0.01, output: 0.5, long: OPENAI_LONG },
  "claude-opus-5-6": { input: 4, cachedInput: 0.2, output: 20 },
  "claude-sonnet-5-6": { input: 2, cachedInput: 0.1, output: 10 },
  "claude-haiku-5-5": {
    input: 0.1,
    cachedInput: 0.01,
    output: 0.5,
    long: { overTokens: 100_000, input: 5, output: 5 },
  },
  "gemini-4-neon": { input: 3, cachedInput: 0.15, output: 15 },
  "gemini-helium": { input: 1.5, cachedInput: 0.075, output: 7.5 },
};

/**
 * What a message usually costs in US dollars, at the model's default effort and without making or listening to audio:
 * the average of the first five messages of a new song, in one run each. A longer chat costs more.
 */
const TYPICAL_MESSAGE_USD: Readonly<Partial<Record<string, number>>> = {
  "gpt-6.2-sol": 0.041,
  "gpt-6.3-astra": 0.137,
  "gpt-6-luna": 0.004,
  "claude-opus-5-6": 0.114,
  "claude-sonnet-5-6": 0.064,
  "claude-haiku-5-5": 0.004,
  "gemini-4-neon": 0.076,
  "gemini-helium": 0.036,
};

/** Null for a model that was not measured. */
export const typicalMessageUsd = (modelId: string): number | null =>
  TYPICAL_MESSAGE_USD[modelId] ?? null;

/** OpenAI and Claude charge this much more to store input for later requests. */
const CACHE_WRITE_RATE = 1.25;
/** And Claude this much to store it for an hour. */
const HOUR_CACHE_WRITE_RATE = 2;

const claudeUsageSchema = z.object({ cache_creation: z.object({ ephemeral_1h_input_tokens: z.number() }) });

/** How much of the stored input Claude keeps for an hour, which the AI SDK only hands on as Claude wrote it. */
function hourCacheWriteTokens(raw: unknown): number {
  const { data } = claudeUsageSchema.safeParse(raw);
  return data?.cache_creation.ephemeral_1h_input_tokens ?? 0;
}

/** What a request cost, or null if the service didn't say or the model has no known price. */
export function chatUsd(
  modelId: string,
  {
    inputTokens,
    outputTokens,
    inputTokenDetails: { cacheReadTokens = 0, cacheWriteTokens = 0 },
    raw,
  }: Pick<LanguageModelUsage, "inputTokens" | "outputTokens" | "inputTokenDetails" | "raw">,
): number | null {
  const price = CHAT_PRICES[modelId];
  if (!price || inputTokens === undefined || outputTokens === undefined) return null;
  const long = price.long && inputTokens > price.long.overTokens ? price.long : undefined;
  const newTokens = inputTokens - cacheReadTokens - cacheWriteTokens;
  const hourTokens = hourCacheWriteTokens(raw);
  const storedTokens = (cacheWriteTokens - hourTokens) * CACHE_WRITE_RATE + hourTokens * HOUR_CACHE_WRITE_RATE;
  const input =
    (newTokens + storedTokens) * price.input +
    cacheReadTokens * price.cachedInput;
  const output = outputTokens * price.output;
  return (input * (long?.input ?? 1) + output * (long?.output ?? 1)) / 1_000_000;
}
