import { createOpenAI } from "@ai-sdk/openai";

import { DEFAULT_OPENAI_BASE_URL, openAiApiKeySchema, openAiBaseUrlSchema, openAiModelSchema, openAiSetInputSchema, type OpenAiConnectionTestResult, type OpenAiResolvedConfig, type OpenAiSettingsStatus, type OpenAiStoredConfig, OPENAI_CONNECTION_TEST_TIMEOUT_MS } from "../shared/openai-settings";
import { DEFAULT_OPENAI_MODEL } from "@composer/assistant/chat-models";
import { OpenAiCredentialStore } from "./openai-credential-store";
import {
  createOpenAiSdkFetch,
  type OpenAiUnderlyingFetch,
} from "./openai-fetch";

export class OpenAiNotConfiguredError extends Error {
  constructor() {
    super("OpenAI is not configured.");
    this.name = "OpenAiNotConfiguredError";
  }
}

export class OpenAiConnectionTestError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "OpenAiConnectionTestError";
  }
}

export class OpenAiStoredConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "OpenAiStoredConfigError";
  }
}

export const STORED_OPENAI_CREDENTIAL_READ_ERROR =
  "Saved OpenAI credentials could not be read. Remove the saved key and add it again.";

export interface OpenAiSettingsEnvironment {
  OPENAI_API_KEY?: string;
  OPENAI_BASE_URL?: string;
  OPENAI_MODEL?: string;
}

export type OpenAiFetch = typeof fetch;

export interface OpenAiSettingsServiceDeps {
  env?: OpenAiSettingsEnvironment;
  fetch?: OpenAiFetch;
  connectionTestTimeoutMs?: number;
}

function trimOrNull(value: string | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed || null;
}

export function redactSensitiveText(
  text: string,
  apiKey: string,
  baseURL = "",
): string {
  let redacted = text;
  if (apiKey) {
    redacted = redacted.split(apiKey).join("[REDACTED]");
  }
  try {
    const parsed = new URL(baseURL);
    if (parsed.username) {
      redacted = redacted.split(parsed.username).join("[REDACTED]");
    }
    if (parsed.password) {
      redacted = redacted.split(parsed.password).join("[REDACTED]");
    }
  } catch {
    // ignore invalid URL during redaction
  }
  return redacted.replace(
    /(authorization|bearer)\s+[a-z0-9._-]+/gi,
    "[REDACTED]",
  );
}

export class OpenAiSettingsService {
  private testInFlight: Promise<OpenAiConnectionTestResult> | null = null;

  constructor(
    private readonly credentialStore: OpenAiCredentialStore,
    private readonly deps: OpenAiSettingsServiceDeps = {},
  ) {}

  async getStatus(): Promise<OpenAiSettingsStatus> {
    const secureStorageAvailable =
      await this.credentialStore.isEncryptionAvailable();
    const hasStoredCredentialFile =
      await this.credentialStore.hasStoredCredentialFile();

    if (hasStoredCredentialFile) {
      try {
        const stored = await this.credentialStore.get();
        if (stored) {
          const resolved = this.normalizeResolvedConfig(stored);
          return {
            configured: true,
            source: "stored",
            secureStorageAvailable,
            baseURL: resolved.baseURL,
            model: resolved.model,
            customBaseUrl: resolved.baseURL !== DEFAULT_OPENAI_BASE_URL,
          };
        }
      } catch {
        return this.buildStoredCredentialFailureStatus(secureStorageAvailable);
      }

      return this.buildStoredCredentialFailureStatus(secureStorageAvailable);
    }

    const configurationError = this.getEnvironmentConfigurationError();
    const environment = configurationError
      ? null
      : this.readEnvironmentConfig();
    if (environment) {
      return {
        configured: true,
        source: "environment",
        secureStorageAvailable,
        baseURL: environment.baseURL,
        model: environment.model,
        customBaseUrl: environment.baseURL !== DEFAULT_OPENAI_BASE_URL,
      };
    }

    return {
      configured: false,
      source: "none",
      secureStorageAvailable,
      baseURL: DEFAULT_OPENAI_BASE_URL,
      model: DEFAULT_OPENAI_MODEL,
      customBaseUrl: false,
      ...(configurationError ? { configurationError } : {}),
    };
  }

  async setConfig(input: unknown): Promise<OpenAiSettingsStatus> {
    const parsed = openAiSetInputSchema.parse(input);
    let existing: OpenAiStoredConfig | null;
    try {
      existing = await this.credentialStore.get();
    } catch {
      existing = null;
    }
    const merged: OpenAiStoredConfig = {
      apiKey: parsed.apiKey,
      ...this.mergeOptionalStoredField(
        "baseURL",
        parsed.baseURL,
        existing?.baseURL,
        DEFAULT_OPENAI_BASE_URL,
      ),
      ...this.mergeOptionalStoredField(
        "model",
        parsed.model,
        existing?.model,
        DEFAULT_OPENAI_MODEL,
      ),
    };
    await this.credentialStore.set(merged);
    return this.getStatus();
  }

  async removeConfig(): Promise<OpenAiSettingsStatus> {
    await this.credentialStore.remove();
    return this.getStatus();
  }

  async resolveConfig(): Promise<OpenAiResolvedConfig> {
    const hasStoredCredentialFile =
      await this.credentialStore.hasStoredCredentialFile();
    if (hasStoredCredentialFile) {
      try {
        const stored = await this.credentialStore.get();
        if (stored) {
          return this.normalizeResolvedConfig(stored);
        }
      } catch {
        throw new OpenAiStoredConfigError(STORED_OPENAI_CREDENTIAL_READ_ERROR);
      }
      throw new OpenAiStoredConfigError(STORED_OPENAI_CREDENTIAL_READ_ERROR);
    }

    const environment = this.readEnvironmentConfig();
    if (environment) {
      return environment;
    }

    throw new OpenAiNotConfiguredError();
  }

  async testConnection(): Promise<OpenAiConnectionTestResult> {
    if (this.testInFlight) {
      return this.testInFlight;
    }

    const run = this.runConnectionTest();
    this.testInFlight = run;
    try {
      return await run;
    } finally {
      this.testInFlight = null;
    }
  }

  private async runConnectionTest(): Promise<OpenAiConnectionTestResult> {
    const config = await this.resolveConfig();
    const fetchImpl = this.deps.fetch ?? fetch;
    const timeoutMs =
      this.deps.connectionTestTimeoutMs ?? OPENAI_CONNECTION_TEST_TIMEOUT_MS;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);

    const modelsUrl = `${config.baseURL.replace(/\/+$/, "")}/models`;

    try {
      const response = await fetchImpl(modelsUrl, {
        method: "GET",
        headers: {
          Authorization: `Bearer ${config.apiKey}`,
        },
        redirect: "manual",
        signal: controller.signal,
      });

      await response.body?.cancel().catch(() => undefined);

      if (response.status === 401 || response.status === 403) {
        throw new OpenAiConnectionTestError(
          "OpenAI rejected the API key. Check the key and try again.",
        );
      }
      if (response.status === 404) {
        throw new OpenAiConnectionTestError(
          "OpenAI models endpoint was not found. Check the base URL.",
        );
      }
      if (response.status === 429) {
        throw new OpenAiConnectionTestError(
          "OpenAI rate-limited the connection test. Try again shortly.",
        );
      }
      if (response.status >= 500) {
        throw new OpenAiConnectionTestError(
          "OpenAI is temporarily unavailable. Try again later.",
        );
      }
      if (!response.ok) {
        throw new OpenAiConnectionTestError(
          "OpenAI connection test failed. Check your settings and try again.",
        );
      }

      return { ok: true };
    } catch (error) {
      if (error instanceof OpenAiConnectionTestError) {
        throw error;
      }
      if (error instanceof Error && error.name === "AbortError") {
        throw new OpenAiConnectionTestError(
          "OpenAI connection test timed out. Check network access and the base URL.",
        );
      }
      const message =
        error instanceof Error ? error.message : "Connection test failed.";
      throw new OpenAiConnectionTestError(
        redactSensitiveText(message, config.apiKey, config.baseURL).slice(
          0,
          240,
        ),
      );
    } finally {
      clearTimeout(timeout);
    }
  }

  private buildStoredCredentialFailureStatus(
    secureStorageAvailable: boolean,
  ): OpenAiSettingsStatus {
    return {
      configured: false,
      source: "stored",
      secureStorageAvailable,
      baseURL: DEFAULT_OPENAI_BASE_URL,
      model: DEFAULT_OPENAI_MODEL,
      customBaseUrl: false,
      configurationError: STORED_OPENAI_CREDENTIAL_READ_ERROR,
    };
  }

  private mergeOptionalStoredField(
    field: "baseURL" | "model",
    nextValue: string | undefined,
    existingValue: string | undefined,
    defaultValue: string,
  ): Pick<OpenAiStoredConfig, "baseURL" | "model"> {
    if (nextValue === undefined) {
      return existingValue ? { [field]: existingValue } : {};
    }
    if (nextValue === defaultValue) {
      return {};
    }
    return { [field]: nextValue };
  }

  private normalizeResolvedConfig(config: {
    apiKey: string;
    baseURL?: string;
    model?: string;
  }): OpenAiResolvedConfig {
    const baseURL = config.baseURL?.trim() || DEFAULT_OPENAI_BASE_URL;
    const model = config.model?.trim() || DEFAULT_OPENAI_MODEL;
    return {
      apiKey: openAiApiKeySchema.parse(config.apiKey),
      baseURL: openAiBaseUrlSchema.parse(baseURL),
      model: openAiModelSchema.parse(model),
    };
  }

  private readEnvironmentConfig(): OpenAiResolvedConfig | null {
    const env = this.deps.env ?? process.env;
    const apiKey = trimOrNull(env.OPENAI_API_KEY);
    if (!apiKey) {
      return null;
    }

    if (this.getEnvironmentConfigurationError()) {
      return null;
    }

    return this.normalizeResolvedConfig({
      apiKey,
      baseURL: trimOrNull(env.OPENAI_BASE_URL) ?? DEFAULT_OPENAI_BASE_URL,
      model: trimOrNull(env.OPENAI_MODEL) ?? DEFAULT_OPENAI_MODEL,
    });
  }

  private getEnvironmentConfigurationError(): string | undefined {
    const env = this.deps.env ?? process.env;
    const apiKey = trimOrNull(env.OPENAI_API_KEY);
    if (!apiKey) {
      return undefined;
    }

    if (!openAiApiKeySchema.safeParse(apiKey).success) {
      return "Environment OPENAI_API_KEY is invalid.";
    }

    const baseURL = trimOrNull(env.OPENAI_BASE_URL);
    if (baseURL && !openAiBaseUrlSchema.safeParse(baseURL).success) {
      return "Environment OPENAI_BASE_URL is invalid.";
    }

    const model = trimOrNull(env.OPENAI_MODEL);
    if (model && !openAiModelSchema.safeParse(model).success) {
      return "Environment OPENAI_MODEL is invalid.";
    }

    return undefined;
  }
}

export function createOpenAiProviderFromConfig(
  config: OpenAiResolvedConfig,
  underlyingFetch?: OpenAiUnderlyingFetch,
) {
  return createOpenAI({
    apiKey: config.apiKey,
    baseURL: config.baseURL,
    fetch: createOpenAiSdkFetch(underlyingFetch),
  });
}
