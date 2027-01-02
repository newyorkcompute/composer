import { createAnthropic } from "@ai-sdk/anthropic";
import { createGoogle } from "@ai-sdk/google";
import type { LanguageModel } from "ai";

import { CHAT_SUMMARY_MODELS, chatSummaryOptions } from "@composer/assistant/chat-summary";
import { chatModelOptions, type ChatModelOptions } from "@composer/assistant/chat-model-options";

import type {
  AgentStatus,
  ChatProviderStatus,
} from "@composer/desktop/shared/agent-chat";
import {
  CHAT_MODELS,
  CHAT_PROVIDER_IDS,
  CHAT_PROVIDER_NAMES,
  CREDIT_CHAT_PROVIDER_IDS,
  type ChatEffort,
  type ChatModelChoice,
  type ChatModelOption,
  type ChatProviderId,
} from "@composer/assistant/chat-models";
import { DEFAULT_OPENAI_BASE_URL } from "@composer/desktop/shared/openai-settings";

import {
  ANTHROPIC_BASE_URL,
  type AnthropicSettingsService,
} from "./anthropic-settings-service";
import type { Codex } from "./codex/codex";
import type { ChatModelSelectionStore } from "./chat-model-selection-store";
import type { ComposerCredits } from "./composer-credits";
import type { GeminiSettingsService } from "./gemini-settings-service";
import {
  createOpenAiProviderFromConfig,
  redactSensitiveText,
  type OpenAiSettingsService,
} from "./openai-settings-service";

export interface ChatModel extends ChatModelOptions {
  /** The company that answers, such as "OpenAI". */
  providerName: string;
  model: LanguageModel;
  /** Shortens a long chat, with the same key. */
  summarizer: { model: LanguageModel } & Pick<ChatModelOptions, "providerOptions">;
  /** A subscription pays, so a request costs nothing by itself. */
  isInPlan?: boolean;
  /** Removes the API key from text that is logged or shown. */
  redact(text: string): string;
}

export interface ChatProviderServiceDeps {
  openAi: Pick<OpenAiSettingsService, "getStatus" | "resolveConfig">;
  gemini: Pick<GeminiSettingsService, "getStatus" | "resolveApiKey">;
  anthropic: Pick<AnthropicSettingsService, "getStatus" | "resolveApiKey">;
  codex: Pick<Codex, "getStatus" | "chat">;
  selection: Pick<ChatModelSelectionStore, "get" | "set">;
  credits?: Pick<ComposerCredits, "activeClient">;
}

/** Which provider answers until the user picks a model, if several have a key. */
const DEFAULT_ORDER: readonly ChatProviderId[] = ["openai", "gemini", "anthropic", "codex"];
/** Which provider answers until the user picks a model, when Composer credits pay. */
const DEFAULT_ON_CREDITS: ChatProviderId = "anthropic";

/** Decides which model answers chat, and builds it. */
export class ChatProviderService {
  constructor(private readonly deps: ChatProviderServiceDeps) {}

  /** Uses the model the user picked, or else the default of a provider that has a key. */
  async getStatus(): Promise<AgentStatus> {
    const [chosen, cloud, ...ownProviders] = await Promise.all([
      this.deps.selection.get(),
      this.deps.credits?.activeClient(),
      ...CHAT_PROVIDER_IDS.map((id) => this.getProviderStatus(id)),
    ]);
    const paysWithCredits = Boolean(cloud);
    const providers = paysWithCredits
      ? ownProviders
          .filter(({ id }) => CREDIT_CHAT_PROVIDER_IDS.some((paid) => paid === id))
          .map((own) => ({ ...own, models: CHAT_MODELS[own.id] }))
      : ownProviders;
    const activeId =
      providers.find(({ id }) => id === chosen?.providerId)?.id ??
      (paysWithCredits
        ? DEFAULT_ON_CREDITS
        : DEFAULT_ORDER.find((id) =>
            providers.some((provider) => provider.id === id && provider.configured),
          ));
    const active = providers.find(({ id }) => id === activeId);
    if (!active) {
      return {
        providerId: null,
        modelId: null,
        effort: null,
        configured: false,
        paysWithCredits,
        providers,
      };
    }
    const model =
      active.models.find(({ id }) => id === chosen?.modelId) ?? active.models[0]!;
    return {
      providerId: active.id,
      modelId: model.id,
      effort: model.defaultEffort ? (chosen?.effort ?? model.defaultEffort) : null,
      configured: active.configured || paysWithCredits,
      paysWithCredits,
      providers,
    };
  }

  async select(choice: ChatModelChoice): Promise<AgentStatus> {
    const effort = choice.effort ?? (await this.deps.selection.get())?.effort;
    await this.deps.selection.set({ ...choice, effort });
    return this.getStatus();
  }

  /** Null when the active provider has no usable key. */
  async resolveModel(): Promise<ChatModel | null> {
    const { providerId, modelId, effort, configured } = await this.getStatus();
    if (!configured || !providerId || !modelId) return null;
    switch (providerId) {
      case "openai":
        return this.openAiModel(modelId, effort);
      case "anthropic":
        return this.claudeModel(modelId, effort);
      case "gemini":
        return this.geminiModel(modelId, effort);
      case "codex":
        return this.codexModel(modelId, effort);
    }
  }

  /** A saved key that can't be read counts as none, so it can't block the other providers. */
  private async getProviderStatus(id: ChatProviderId): Promise<ChatProviderStatus> {
    try {
      if (id === "openai") {
        const status = await this.deps.openAi.getStatus();
        return { id, configured: status.configured, models: openAiModels(status) };
      }
      const { configured } = await this.deps[id].getStatus();
      return { id, configured, models: CHAT_MODELS[id] };
    } catch {
      return { id, configured: false, models: CHAT_MODELS[id] };
    }
  }

  private async geminiModel(modelId: string, effort: ChatEffort | null): Promise<ChatModel> {
    const apiKey = await this.deps.gemini.resolveApiKey();
    const google = createGoogle({ apiKey });
    return {
      providerName: CHAT_PROVIDER_NAMES.gemini,
      model: google(modelId),
      summarizer: { model: google(CHAT_SUMMARY_MODELS.gemini), ...chatSummaryOptions("gemini") },
      ...chatModelOptions("gemini", effort),
      redact: (text) => redactSensitiveText(text, apiKey),
    };
  }

  private codexModel(modelId: string, effort: ChatEffort | null): ChatModel {
    const { chat } = this.deps.codex;
    return {
      providerName: CHAT_PROVIDER_NAMES.codex,
      model: chat.model(modelId),
      summarizer: { model: chat.model(CHAT_SUMMARY_MODELS.codex), ...chatSummaryOptions("codex") },
      ...chatModelOptions("codex", effort),
      isInPlan: true,
      // Composer never sees the login, so there is nothing to remove.
      redact: (text) => text,
    };
  }

  private async claudeModel(modelId: string, effort: ChatEffort | null): Promise<ChatModel> {
    const apiKey = await this.deps.anthropic.resolveApiKey();
    const anthropic = createAnthropic({ apiKey, baseURL: ANTHROPIC_BASE_URL });
    return {
      providerName: CHAT_PROVIDER_NAMES.anthropic,
      model: anthropic(modelId),
      summarizer: { model: anthropic(CHAT_SUMMARY_MODELS.anthropic), ...chatSummaryOptions("anthropic") },
      ...chatModelOptions("anthropic", effort),
      redact: (text) => redactSensitiveText(text, apiKey),
    };
  }

  private async openAiModel(modelId: string, effort: ChatEffort | null): Promise<ChatModel> {
    const config = await this.deps.openAi.resolveConfig();
    const openai = createOpenAiProviderFromConfig(config);
    const isCustomEndpoint = config.baseURL !== DEFAULT_OPENAI_BASE_URL;
    return {
      providerName: CHAT_PROVIDER_NAMES.openai,
      model: openai(modelId),
      // Another endpoint may have no other model, and may reject a request with a mark it does not know.
      summarizer: isCustomEndpoint
        ? { model: openai(modelId), providerOptions: chatModelOptions("openai", null).providerOptions }
        : { model: openai(CHAT_SUMMARY_MODELS.openai), ...chatSummaryOptions("openai") },
      ...chatModelOptions("openai", effort),
      ...(isCustomEndpoint && { cachePoint: undefined }),
      redact: (text) => redactSensitiveText(text, config.apiKey, config.baseURL),
    };
  }
}

/**
 * The model named in Settings comes first. A custom endpoint may have no other, and may
 * reject an effort.
 */
function openAiModels({
  model,
  customBaseUrl,
}: {
  model: string;
  customBaseUrl: boolean;
}): ChatModelOption[] {
  const known = CHAT_MODELS.openai.find(({ id }) => id === model);
  if (customBaseUrl) return [{ id: model, name: known?.name ?? model }];
  return [
    known ?? { id: model, name: model },
    ...CHAT_MODELS.openai.filter(({ id }) => id !== model),
  ];
}
