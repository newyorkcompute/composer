import { z } from "zod";

import { DEFAULT_OPENAI_MODEL } from "./openai-settings";

export const CHAT_PROVIDER_IDS = ["openai", "anthropic", "gemini"] as const;
export type ChatProviderId = (typeof CHAT_PROVIDER_IDS)[number];
export const chatProviderIdSchema = z.enum(CHAT_PROVIDER_IDS);

export const CHAT_PROVIDER_NAMES: Record<ChatProviderId, string> = {
  openai: "OpenAI",
  anthropic: "Claude",
  gemini: "Gemini",
};

export interface ChatModelOption {
  id: string;
  name: string;
}

/** The models chat offers. The first of each provider is its default. */
export const CHAT_MODELS: Record<ChatProviderId, readonly ChatModelOption[]> = {
  openai: [
    { id: DEFAULT_OPENAI_MODEL, name: "GPT-6.2 Sol" },
    { id: "gpt-6.3-astra", name: "GPT-6.3 Astra" },
    { id: "gpt-6-luna", name: "GPT-6 Luna" },
  ],
  anthropic: [
    { id: "claude-opus-5-6", name: "Claude Opus 5.6" },
    { id: "claude-sonnet-5-6", name: "Claude Sonnet 5.6" },
    { id: "claude-haiku-5-5", name: "Claude Haiku 5.5" },
  ],
  gemini: [
    { id: "gemini-4-neon", name: "Gemini 4 Neon" },
    { id: "gemini-helium", name: "Gemini Helium" },
  ],
};

export const chatModelChoiceSchema = z
  .object({
    providerId: chatProviderIdSchema,
    modelId: z.string().trim().min(1).max(128),
  })
  .strict();
export type ChatModelChoice = z.infer<typeof chatModelChoiceSchema>;

/** Hears audio, whichever model answers chat. Its accuracy was measured, so don't swap it untested. */
export const LISTENING_MODEL = "gemini-4-neon";
