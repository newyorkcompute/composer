import {
  apiKeySchema,
  type ApiKeyConnectionTestResult,
  type ApiKeySettingsStatus,
} from "@composer/desktop/shared/api-key-settings";

import type { ApiKeyCredentialStore } from "./api-key-credential-store";

export interface ApiKeyService {
  /** Named in errors, such as "Gemini". */
  name: string;
  getEnvironmentKey(): string | undefined;
  /** A free request that only succeeds with a valid key. */
  testRequest(apiKey: string): { url: string; headers: Record<string, string> };
  createNotConfiguredError(): Error;
}

/** Saves, finds and tests the API key of one service. A saved key wins over the environment. */
export class ApiKeySettingsService {
  constructor(
    private readonly credentialStore: ApiKeyCredentialStore,
    private readonly service: ApiKeyService,
    private readonly fetchImpl?: typeof fetch,
  ) {}

  async getStatus(): Promise<ApiKeySettingsStatus> {
    const storedKey = await this.credentialStore.get();
    const source = storedKey
      ? "stored"
      : this.getEnvironmentKey()
        ? "environment"
        : "none";
    return {
      configured: source !== "none",
      source,
      secureStorageAvailable:
        await this.credentialStore.isEncryptionAvailable(),
    };
  }

  async setApiKey(input: unknown): Promise<ApiKeySettingsStatus> {
    await this.credentialStore.set(apiKeySchema.parse(input));
    return this.getStatus();
  }

  async removeApiKey(): Promise<ApiKeySettingsStatus> {
    await this.credentialStore.remove();
    return this.getStatus();
  }

  async resolveApiKey(): Promise<string> {
    const apiKey = (await this.credentialStore.get()) ?? this.getEnvironmentKey();
    if (!apiKey) throw this.service.createNotConfiguredError();
    return apiKey;
  }

  async testConnection(): Promise<ApiKeyConnectionTestResult> {
    const { url, headers } = this.service.testRequest(await this.resolveApiKey());
    const response = await (this.fetchImpl ?? fetch)(url, {
      method: "GET",
      headers,
    });
    if (!response.ok) {
      throw new Error(`${this.service.name} API returned HTTP ${response.status}.`);
    }
    return { ok: true };
  }

  private getEnvironmentKey(): string | undefined {
    return this.service.getEnvironmentKey()?.trim() || undefined;
  }
}
