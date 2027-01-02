import { z } from "zod";

export const DEFAULT_OPENAI_MODEL = "gpt-6.2-sol";

/** Those that Composer credits can pay for. */
export const CREDIT_CHAT_PROVIDER_IDS = ["openai", "anthropic", "gemini"] as const;
export type CreditChatProviderId = (typeof CREDIT_CHAT_PROVIDER_IDS)[number];

/** Codex needs no key: it runs on the user's own computer, and their ChatGPT plan pays. */
export const CHAT_PROVIDER_IDS = [...CREDIT_CHAT_PROVIDER_IDS, "codex"] as const;
export type ChatProviderId = (typeof CHAT_PROVIDER_IDS)[number];
export const chatProviderIdSchema = z.enum(CHAT_PROVIDER_IDS);

export const CHAT_PROVIDER_NAMES: Record<ChatProviderId, string> = {
  openai: "OpenAI",
  anthropic: "Claude",
  gemini: "Gemini",
  codex: "Codex",
};

/** How hard a model thinks before it answers. Every model in CHAT_MODELS takes these four. */
export const CHAT_EFFORTS = ["low", "medium", "high", "xhigh"] as const;
export type ChatEffort = (typeof CHAT_EFFORTS)[number];
export const chatEffortSchema = z.enum(CHAT_EFFORTS);

export const CHAT_EFFORT_NAMES: Record<ChatEffort, string> = {
  low: "Low",
  medium: "Medium",
  high: "High",
  xhigh: "Extra high",
};

export interface ChatModelOption {
  id: string;
  name: string;
  /** Used until the user picks one. Missing for a model that may not take an effort. */
  defaultEffort?: ChatEffort;
}

/** The models chat offers. The first of each provider is its default. */
export const CHAT_MODELS: Record<ChatProviderId, readonly ChatModelOption[]> = {
  openai: [
    { id: DEFAULT_OPENAI_MODEL, name: "GPT-6.2 Sol", defaultEffort: "medium" },
    { id: "gpt-6.3-astra", name: "GPT-6.3 Astra", defaultEffort: "medium" },
    { id: "gpt-6-luna", name: "GPT-6 Luna", defaultEffort: "medium" },
  ],
  anthropic: [
    { id: "claude-opus-5-6", name: "Claude Opus 5.6", defaultEffort: "medium" },
    { id: "claude-sonnet-5-6", name: "Claude Sonnet 5.6", defaultEffort: "medium" },
    { id: "claude-haiku-5-5", name: "Claude Haiku 5.5", defaultEffort: "medium" },
  ],
  // They think hard by default, which makes simple requests slow.
  gemini: [
    { id: "gemini-4-neon", name: "Gemini 4 Neon", defaultEffort: "low" },
    { id: "gemini-helium", name: "Gemini Helium", defaultEffort: "low" },
  ],
  codex: [
    { id: DEFAULT_OPENAI_MODEL, name: "GPT-6.2 Sol", defaultEffort: "medium" },
    { id: "gpt-6.3-astra", name: "GPT-6.3 Astra", defaultEffort: "medium" },
    { id: "gpt-6.2-astra", name: "GPT-6.2 Astra", defaultEffort: "medium" },
  ],
};

export const chatModelChoiceSchema = z
  .object({
    providerId: chatProviderIdSchema,
    modelId: z.string().trim().min(1).max(128),
    /** Leave it out to keep the one picked before. */
    effort: chatEffortSchema.optional(),
  })
  .strict();
export type ChatModelChoice = z.infer<typeof chatModelChoiceSchema>;

/** Hears audio, whichever model answers chat. Its accuracy was measured, so don't swap it untested. */
export const LISTENING_MODEL = "gemini-4-neon";
/** Hears audio for someone with Codex and no Gemini key. The other models there can't. */
export const CODEX_LISTENING_MODEL = "gpt-6.3-astra";
