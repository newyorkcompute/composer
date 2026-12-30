import { createGoogle } from "@ai-sdk/google";
import { NoTranscriptGeneratedError, transcribe, type TranscriptionModel } from "ai";

import {
  DICTATION_MODELS,
  dictationUsd,
  dictationVocabulary,
  type DictationProviderId,
} from "@composer/assistant/dictation";
import { dictationProvider, type DictationRequest } from "@composer/desktop/shared/dictation";
import type { ReportSpend } from "@composer/desktop/shared/session-cost";

import type { ChatProviderService } from "./chat-provider-service";
import type { ComposerCredits } from "./composer-credits";
import type { GeminiSettingsService } from "./gemini-settings-service";
import {
  createOpenAiProviderFromConfig,
  redactSensitiveText,
  type OpenAiSettingsService,
} from "./openai-settings-service";

/** Five minutes of speech is about 10 MB, which takes a slow connection a while to send. Our server stops after 160 seconds, so its answer comes first. */
const TIMEOUT_MS = 240_000;
const MAX_ERROR_MESSAGE_CHARS = 240;

export interface DictationServiceDeps {
  chatProvider: Pick<ChatProviderService, "getStatus">;
  openAi: Pick<OpenAiSettingsService, "resolveConfig">;
  gemini: Pick<GeminiSettingsService, "resolveApiKey">;
  credits?: Pick<ComposerCredits, "activeClient">;
  onSpend?: ReportSpend;
  fetch?: typeof fetch;
}

interface DictationModel {
  model: TranscriptionModel;
  providerOptions: Parameters<typeof transcribe>[0]["providerOptions"];
  /** Removes the API key from text that is shown. */
  redact(text: string): string;
}

/** Turns what the user says into text for the chat box. */
export class DictationService {
  constructor(private readonly deps: DictationServiceDeps) {}

  /** Empty if no words were heard. */
  async transcribe(request: DictationRequest): Promise<string> {
    const timeout = AbortSignal.timeout(TIMEOUT_MS);
    const server = await this.deps.credits?.activeClient();
    try {
      return await (server
        ? server.transcribe(request, timeout)
        : this.transcribeWithOwnKey(request, timeout));
    } catch (error) {
      if (timeout.aborted) {
        throw new Error("Turning your speech into text took too long.", { cause: error });
      }
      throw error;
    }
  }

  private async transcribeWithOwnKey(
    { wav, names }: DictationRequest,
    abortSignal: AbortSignal,
  ): Promise<string> {
    const providerId = dictationProvider(await this.deps.chatProvider.getStatus());
    if (!providerId) throw new Error("Dictation needs an OpenAI or Gemini key.");
    const reportSpend = () =>
      this.deps.onSpend?.({ kind: "chat", usd: dictationUsd(providerId, wav.byteLength) });
    const { redact, ...model } = await this.resolveModel(providerId, dictationVocabulary(names));
    try {
      const { text } = await transcribe({
        ...model,
        audio: wav,
        // Each try is paid for, so trying again is up to the user.
        maxRetries: 0,
        abortSignal,
      });
      reportSpend();
      return text.trim();
    } catch (error) {
      if (NoTranscriptGeneratedError.isInstance(error)) {
        reportSpend();
        return "";
      }
      const reason = error instanceof Error ? error.message : "Unknown error.";
      throw new Error(
        `Could not turn your speech into text. ${redact(reason).slice(0, MAX_ERROR_MESSAGE_CHARS)}`,
        { cause: error },
      );
    }
  }

  private async resolveModel(
    providerId: DictationProviderId,
    vocabulary: string[],
  ): Promise<DictationModel> {
    const { id: modelId } = DICTATION_MODELS[providerId];
    if (providerId === "openai") {
      const config = await this.deps.openAi.resolveConfig();
      return {
        model: createOpenAiProviderFromConfig(config, this.deps.fetch).transcription(modelId),
        providerOptions: { openai: { keywords: vocabulary } },
        redact: (text) => redactSensitiveText(text, config.apiKey, config.baseURL),
      };
    }
    const apiKey = await this.deps.gemini.resolveApiKey();
    return {
      model: createGoogle({ apiKey, fetch: this.deps.fetch }).transcription(modelId),
      // Smart leaves out "um" and what the speaker takes back.
      providerOptions: { google: { mode: "SMART", customVocabulary: vocabulary } },
      redact: (text) => redactSensitiveText(text, apiKey),
    };
  }
}
