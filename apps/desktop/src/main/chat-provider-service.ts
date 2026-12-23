import { createGoogleGenerativeAI } from "@ai-sdk/google";
import type { LanguageModel, streamText } from "ai";

import type { AgentStatus } from "@composer/desktop/shared/agent-chat";
import {
  GEMINI_CHAT_MODEL,
  type ChatProviderId,
} from "@composer/desktop/shared/chat-provider";

import type { GeminiSettingsService } from "./gemini-settings-service";
import {
  createOpenAiProviderFromConfig,
  redactSensitiveText,
  type OpenAiSettingsService,
} from "./openai-settings-service";
import type { ProviderSelectionStore } from "./provider-selection-store";

export interface ChatModel {
  model: LanguageModel;
  providerOptions?: Parameters<typeof streamText>[0]["providerOptions"];
  /** Removes the API key from text that is logged or shown. */
  redact(text: string): string;
}

export interface ChatProviderServiceDeps {
  openAi: Pick<OpenAiSettingsService, "getStatus" | "resolveConfig">;
  gemini: Pick<GeminiSettingsService, "getStatus" | "resolveApiKey">;
  selection: Pick<ProviderSelectionStore<ChatProviderId>, "get" | "set">;
}

/** Decides which service answers chat, and builds its model. */
export class ChatProviderService {
  constructor(private readonly deps: ChatProviderServiceDeps) {}

  /** Uses the provider the user picked, or else whichever one has a key. */
  async getStatus(): Promise<AgentStatus> {
    const chosen = await this.deps.selection.get();
    if (chosen) {
      return { providerId: chosen, configured: await this.hasKey(chosen) };
    }
    for (const providerId of ["openai", "gemini"] as const) {
      if (await this.hasKey(providerId)) return { providerId, configured: true };
    }
    return { providerId: null, configured: false };
  }

  /** A saved key that can't be read counts as none, so it can't block the other provider. */
  private async hasKey(providerId: ChatProviderId): Promise<boolean> {
    const settings = providerId === "gemini" ? this.deps.gemini : this.deps.openAi;
    try {
      return (await settings.getStatus()).configured;
    } catch {
      return false;
    }
  }

  async select(providerId: ChatProviderId): Promise<AgentStatus> {
    await this.deps.selection.set(providerId);
    return this.getStatus();
  }

  /** Null when the active provider has no usable key. */
  async resolveModel(): Promise<ChatModel | null> {
    const { providerId, configured } = await this.getStatus();
    if (!configured) return null;
    return providerId === "gemini" ? this.geminiModel() : this.openAiModel();
  }

  private async geminiModel(): Promise<ChatModel> {
    const apiKey = await this.deps.gemini.resolveApiKey();
    return {
      model: createGoogleGenerativeAI({ apiKey })(GEMINI_CHAT_MODEL),
      // The model thinks hard by default, which makes simple requests slow.
      providerOptions: { google: { thinkingConfig: { thinkingLevel: "low" } } },
      redact: (text) => redactSensitiveText(text, apiKey),
    };
  }

  private async openAiModel(): Promise<ChatModel | null> {
    const config = await this.deps.openAi.resolveConfig();
    if (!config) return null;
    return {
      model: createOpenAiProviderFromConfig(config)(config.model),
      redact: (text) => redactSensitiveText(text, config.apiKey, config.baseURL),
    };
  }
}
