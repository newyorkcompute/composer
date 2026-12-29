import { createAnthropic } from "@ai-sdk/anthropic";
import { createGoogle } from "@ai-sdk/google";
import { createOpenAI } from "@ai-sdk/openai";
import type { LanguageModel } from "ai";

import { chatModelOptions, type ChatModelOptions } from "@composer/assistant/chat-model-options";

import type {
  AgentStatus,
  ChatProviderStatus,
} from "@composer/desktop/shared/agent-chat";
import {
  CHAT_MODELS,
  CHAT_PROVIDER_IDS,
  CHAT_PROVIDER_NAMES,
  CHATGPT_PLAN,
  type ChatEffort,
  type ChatModelChoice,
  type ChatModelOption,
  type ChatProviderId,
  type ChatSourceId,
} from "@composer/assistant/chat-models";
import { DEFAULT_OPENAI_BASE_URL } from "@composer/desktop/shared/openai-settings";

import {
  ANTHROPIC_BASE_URL,
  type AnthropicSettingsService,
} from "./anthropic-settings-service";
import type { ChatModelSelectionStore } from "./chat-model-selection-store";
import type { ChatGptPlan } from "./chatgpt-plan";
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
  /** Removes the API key from text that is logged or shown. */
  redact(text: string): string;
  /** Set when the user's ChatGPT plan pays. It names the account, for `keepNotesAs`. */
  planNotes?: string;
}

export interface ChatProviderServiceDeps {
  openAi: Pick<OpenAiSettingsService, "getStatus" | "resolveConfig">;
  gemini: Pick<GeminiSettingsService, "getStatus" | "resolveApiKey">;
  anthropic: Pick<AnthropicSettingsService, "getStatus" | "resolveApiKey">;
  chatGpt?: Pick<ChatGptPlan, "getModels" | "getAccountTag" | "fetch" | "apiUrl">;
  selection: Pick<ChatModelSelectionStore, "get" | "set" | "clear">;
  credits?: Pick<ComposerCredits, "activeClient">;
}

/** Which one answers until the user picks a model, if several can. */
const DEFAULT_ORDER: readonly ChatSourceId[] = [CHATGPT_PLAN, "openai", "gemini", "anthropic"];

/** Decides which model answers chat, and builds it. */
export class ChatProviderService {
  constructor(private readonly deps: ChatProviderServiceDeps) {}

  /** Uses the model the user picked, or else the default of a provider that has a key. */
  async getStatus(): Promise<AgentStatus> {
    const [chosen, cloud, plan, ...ownProviders] = await Promise.all([
      this.deps.selection.get(),
      this.deps.credits?.activeClient(),
      this.getPlanStatus(),
      ...CHAT_PROVIDER_IDS.map((id) => this.getProviderStatus(id)),
    ]);
    const paysWithCredits = Boolean(cloud);
    const canAnswer = ({ id, configured }: ChatProviderStatus) =>
      configured || (paysWithCredits && id !== CHATGPT_PLAN);
    const providers: ChatProviderStatus[] = [
      plan,
      ...ownProviders.map((own) =>
        paysWithCredits ? { ...own, models: CHAT_MODELS[own.id] } : own,
      ),
    ];
    const activeId =
      chosen?.providerId ??
      DEFAULT_ORDER.find((id) =>
        providers.some((provider) => provider.id === id && canAnswer(provider)),
      );
    const active = providers.find(({ id }) => id === activeId);
    const model = active?.models.find(({ id }) => id === chosen?.modelId) ?? active?.models[0];
    if (!active || !model) {
      return {
        // Kept for a ChatGPT plan whose sign-in ended, so that nothing else pays instead.
        providerId: active?.id ?? null,
        modelId: null,
        effort: null,
        configured: false,
        paysWithCredits,
        providers,
      };
    }
    return {
      providerId: active.id,
      modelId: model.id,
      effort: model.defaultEffort ? (chosen?.effort ?? model.defaultEffort) : null,
      configured: canAnswer(active),
      paysWithCredits,
      providers,
    };
  }

  async select(choice: ChatModelChoice): Promise<AgentStatus> {
    const effort = choice.effort ?? (await this.deps.selection.get())?.effort;
    await this.deps.selection.set({ ...choice, effort });
    return this.getStatus();
  }

  /** People sign in with ChatGPT to use their plan, so that answers until they pick another model. */
  async startUsingPlan(): Promise<void> {
    const { models } = await this.getPlanStatus();
    if (models[0]) await this.select({ providerId: CHATGPT_PLAN, modelId: models[0].id });
  }

  /** After signing out, chat goes back to whatever else can answer. */
  async stopUsingPlan(): Promise<void> {
    const chosen = await this.deps.selection.get();
    if (chosen?.providerId === CHATGPT_PLAN) await this.deps.selection.clear();
  }

  /** Null when the active provider has no usable key. */
  async resolveModel(): Promise<ChatModel | null> {
    const { providerId, modelId, effort, configured } = await this.getStatus();
    if (!configured || !providerId || !modelId) return null;
    switch (providerId) {
      case CHATGPT_PLAN:
        return this.planModel(modelId, effort);
      case "openai":
        return this.openAiModel(modelId, effort);
      case "anthropic":
        return this.claudeModel(modelId, effort);
      case "gemini":
        return this.geminiModel(modelId, effort);
    }
  }

  /** A saved key that can't be read counts as none, so it can't block the other providers. */
  private async getProviderStatus(
    id: ChatProviderId,
  ): Promise<ChatProviderStatus & { id: ChatProviderId }> {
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

  private async getPlanStatus(): Promise<ChatProviderStatus> {
    const models = await this.deps.chatGpt?.getModels();
    return { id: CHATGPT_PLAN, configured: Boolean(models), models: models ?? [] };
  }

  private async planModel(modelId: string, effort: ChatEffort | null): Promise<ChatModel | null> {
    const { chatGpt } = this.deps;
    if (!chatGpt) return null;
    const { providerOptions, ...options } = chatModelOptions("openai", effort);
    return {
      providerName: "ChatGPT",
      // `fetch` adds the real token.
      model: createOpenAI({ apiKey: "chatgpt-plan", baseURL: chatGpt.apiUrl, fetch: chatGpt.fetch })(
        modelId,
      ),
      ...options,
      // A plan only takes requests that OpenAI doesn't store.
      providerOptions: { openai: { ...providerOptions?.openai, store: false } },
      redact: (text) => redactSensitiveText(text, ""),
      planNotes: `chatgpt-${await chatGpt.getAccountTag()}`,
    };
  }

  private async geminiModel(modelId: string, effort: ChatEffort | null): Promise<ChatModel> {
    const apiKey = await this.deps.gemini.resolveApiKey();
    return {
      providerName: CHAT_PROVIDER_NAMES.gemini,
      model: createGoogle({ apiKey })(modelId),
      ...chatModelOptions("gemini", effort),
      redact: (text) => redactSensitiveText(text, apiKey),
    };
  }

  private async claudeModel(modelId: string, effort: ChatEffort | null): Promise<ChatModel> {
    const apiKey = await this.deps.anthropic.resolveApiKey();
    return {
      providerName: CHAT_PROVIDER_NAMES.anthropic,
      model: createAnthropic({ apiKey, baseURL: ANTHROPIC_BASE_URL })(modelId),
      ...chatModelOptions("anthropic", effort),
      redact: (text) => redactSensitiveText(text, apiKey),
    };
  }

  private async openAiModel(modelId: string, effort: ChatEffort | null): Promise<ChatModel> {
    const config = await this.deps.openAi.resolveConfig();
    return {
      providerName: CHAT_PROVIDER_NAMES.openai,
      model: createOpenAiProviderFromConfig(config)(modelId),
      ...chatModelOptions("openai", effort),
      // Another endpoint may reject a request with a mark it does not know.
      ...(config.baseURL !== DEFAULT_OPENAI_BASE_URL && { cachePoint: undefined }),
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
