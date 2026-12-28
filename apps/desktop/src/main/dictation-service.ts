import { createGoogle } from "@ai-sdk/google";
import { NoTranscriptGeneratedError, transcribe, type TranscriptionModel } from "ai";

import {
  DICTATION_MODELS,
  DICTATION_SAMPLE_RATE,
  dictationProvider,
  type DictationProviderId,
  type DictationRequest,
} from "@composer/desktop/shared/dictation";
import type { ReportSpend } from "@composer/desktop/shared/session-cost";

import type { ChatProviderService } from "./chat-provider-service";
import type { GeminiSettingsService } from "./gemini-settings-service";
import {
  createOpenAiProviderFromConfig,
  redactSensitiveText,
  type OpenAiSettingsService,
} from "./openai-settings-service";

/** Five minutes of speech is about 10 MB, which takes a slow connection a while to send. */
const TIMEOUT_MS = 180_000;
const MAX_ERROR_MESSAGE_CHARS = 240;
const MAX_NAME_CHARS = 60;

/** Words that people say to Composer and that are easily misheard. */
const MUSIC_WORDS = [
  "BPM",
  "MIDI",
  "EQ",
  "808",
  "hi-hat",
  "snare",
  "kick",
  "sub bass",
  "synth",
  "pluck",
  "pad",
  "arpeggio",
  "Rhodes",
  "lo-fi",
  "reverb",
  "sidechain",
  "bitcrusher",
  "flanger",
  "phaser",
  "stems",
  "Lyria",
  "ElevenLabs",
  "ACE Music",
];

/** OpenAI refuses the whole request if a keyword has a line break or an angle bracket. */
function toVocabulary(names: readonly string[]): string[] {
  const cleaned = names.map((name) =>
    name.replace(/[<>\s]+/g, " ").trim().slice(0, MAX_NAME_CHARS),
  );
  return [...new Set([...MUSIC_WORDS, ...cleaned])].filter(Boolean);
}

export interface DictationServiceDeps {
  chatProvider: Pick<ChatProviderService, "getStatus">;
  openAi: Pick<OpenAiSettingsService, "resolveConfig">;
  gemini: Pick<GeminiSettingsService, "resolveApiKey">;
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
  async transcribe({ wav, names }: DictationRequest): Promise<string> {
    const providerId = dictationProvider(await this.deps.chatProvider.getStatus());
    if (!providerId) throw new Error("Dictation needs an OpenAI or Gemini key.");
    const reportSpend = () => {
      const minutes = wav.byteLength / (DICTATION_SAMPLE_RATE * 2) / 60;
      const usd = minutes * DICTATION_MODELS[providerId].usdPerMinute;
      this.deps.onSpend?.({ kind: "chat", usd });
    };
    const { redact, ...request } = await this.resolveModel(providerId, toVocabulary(names));
    const timeout = AbortSignal.timeout(TIMEOUT_MS);
    try {
      const { text } = await transcribe({
        ...request,
        audio: wav,
        // Each try is paid for, so trying again is up to the user.
        maxRetries: 0,
        abortSignal: timeout,
      });
      reportSpend();
      return text.trim();
    } catch (error) {
      if (NoTranscriptGeneratedError.isInstance(error)) {
        reportSpend();
        return "";
      }
      if (timeout.aborted) {
        throw new Error("Turning your speech into text took too long.", { cause: error });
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
