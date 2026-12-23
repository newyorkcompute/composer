import { z } from "zod";

export const CHAT_PROVIDER_IDS = ["gemini", "openai"] as const;
export type ChatProviderId = (typeof CHAT_PROVIDER_IDS)[number];
export const chatProviderIdSchema = z.enum(CHAT_PROVIDER_IDS);

export const CHAT_PROVIDER_NAMES: Record<ChatProviderId, string> = {
  gemini: "Gemini",
  openai: "OpenAI",
};

export const GEMINI_CHAT_MODEL = "gemini-4-neon";
