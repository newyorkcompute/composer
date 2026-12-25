import { createAnthropic } from "@ai-sdk/anthropic";
import { createGoogle } from "@ai-sdk/google";
import type { LanguageModel, streamText } from "ai";

import type {
  AgentStatus,
  ChatProviderStatus,
} from "@composer/desktop/shared/agent-chat";
import {
  CHAT_MODELS,
  CHAT_PROVIDER_IDS,
  type ChatEffort,
  type ChatModelChoice,
  type ChatModelOption,
  type ChatProviderId,
} from "@composer/desktop/shared/chat-provider";
import { DEFAULT_OPENAI_BASE_URL } from "@composer/desktop/shared/openai-settings";

import {
  ANTHROPIC_BASE_URL,
  type AnthropicSettingsService,
} from "./anthropic-settings-service";
import type { ChatModelSelectionStore } from "./chat-model-selection-store";
import type { GeminiSettingsService } from "./gemini-settings-service";
import {
  createOpenAiProviderFromConfig,
  redactSensitiveText,
  type OpenAiSettingsService,
} from "./openai-settings-service";

type ProviderOptions = Parameters<typeof streamText>[0]["providerOptions"];

export interface ChatModel {
  model: LanguageModel;
  providerOptions?: ProviderOptions;
  /**
   * Goes on the end of a stretch that later requests repeat, so the provider stores
   * it and rereads it cheaply. Gemini needs no mark. Claude takes four per request, and
   * OpenAI three.
   */
  cachePoint?: ProviderOptions;
  /** Removes the API key from text that is logged or shown. */
  redact(text: string): string;
}

export interface ChatProviderServiceDeps {
  openAi: Pick<OpenAiSettingsService, "getStatus" | "resolveConfig">;
  gemini: Pick<GeminiSettingsService, "getStatus" | "resolveApiKey">;
  anthropic: Pick<AnthropicSettingsService, "getStatus" | "resolveApiKey">;
  selection: Pick<ChatModelSelectionStore, "get" | "set">;
}

/** Which provider answers until the user picks a model, if several have a key. */
const DEFAULT_ORDER: readonly ChatProviderId[] = ["openai", "gemini", "anthropic"];

/** Decides which model answers chat, and builds it. */
export class ChatProviderService {
  constructor(private readonly deps: ChatProviderServiceDeps) {}

  /** Uses the model the user picked, or else the default of a provider that has a key. */
  async getStatus(): Promise<AgentStatus> {
    const [chosen, ...providers] = await Promise.all([
      this.deps.selection.get(),
      ...CHAT_PROVIDER_IDS.map((id) => this.getProviderStatus(id)),
    ]);
    const activeId =
      chosen?.providerId ??
      DEFAULT_ORDER.find((id) =>
        providers.some((provider) => provider.id === id && provider.configured),
      );
    const active = providers.find(({ id }) => id === activeId);
    if (!active) {
      return { providerId: null, modelId: null, effort: null, configured: false, providers };
    }
    const model =
      active.models.find(({ id }) => id === chosen?.modelId) ?? active.models[0]!;
    return {
      providerId: active.id,
      modelId: model.id,
      effort: model.defaultEffort ? (chosen?.effort ?? model.defaultEffort) : null,
      configured: active.configured,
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
    return {
      model: createGoogle({ apiKey })(modelId),
      ...(effort && {
        providerOptions: { google: { thinkingConfig: { thinkingLevel: effort } } },
      }),
      redact: (text) => redactSensitiveText(text, apiKey),
    };
  }

  private async claudeModel(modelId: string, effort: ChatEffort | null): Promise<ChatModel> {
    const apiKey = await this.deps.anthropic.resolveApiKey();
    return {
      model: createAnthropic({ apiKey, baseURL: ANTHROPIC_BASE_URL })(modelId),
      providerOptions: {
        anthropic: {
          ...(effort && { effort }),
          thinking: {
            type: "adaptive",
            // Claude can reject its earlier thinking once anything before it changes, and
            // the project snapshot does with every edit. This drops it instead.
            blockBinding: { prefixMismatchBehavior: "drop_block" },
          },
        },
      },
      cachePoint: { anthropic: { cacheControl: { type: "ephemeral" } } },
      redact: (text) => redactSensitiveText(text, apiKey),
    };
  }

  private async openAiModel(modelId: string, effort: ChatEffort | null): Promise<ChatModel> {
    const config = await this.deps.openAi.resolveConfig();
    return {
      model: createOpenAiProviderFromConfig(config)(modelId),
      // With an effort, the SDK also asks for a summary of the thinking, which chat never shows.
      ...(effort && {
        providerOptions: { openai: { reasoningEffort: effort, reasoningSummary: null } },
      }),
      // Another endpoint may reject a request with a mark it does not know.
      ...(config.baseURL === DEFAULT_OPENAI_BASE_URL && {
        cachePoint: { openai: { promptCacheBreakpoint: { mode: "explicit" } } },
      }),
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
