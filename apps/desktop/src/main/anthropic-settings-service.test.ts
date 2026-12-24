import { describe, expect, it, vi } from "vitest";

import { AnthropicSettingsService } from "./anthropic-settings-service";
import type { ApiKeyCredentialStore } from "./api-key-credential-store";

function createService(environmentKey: string, response: Partial<Response> = { ok: true }) {
  let stored: string | null = null;
  const store = {
    get: async () => stored,
    set: async (key: string) => {
      stored = key;
    },
    remove: async () => {
      stored = null;
    },
    isEncryptionAvailable: async () => true,
  } as unknown as ApiKeyCredentialStore;
  const fetch = vi.fn().mockResolvedValue(response);
  return {
    fetch,
    service: new AnthropicSettingsService(store, {
      env: { ANTHROPIC_API_KEY: environmentKey },
      fetch,
    }),
  };
}

describe("AnthropicSettingsService", () => {
  it("prefers a saved key, and goes back to ANTHROPIC_API_KEY without it", async () => {
    const { service } = createService("env-key");
    await expect(service.setApiKey(" saved-key ")).resolves.toMatchObject({ source: "stored" });
    await expect(service.resolveApiKey()).resolves.toBe("saved-key");
    await expect(service.removeApiKey()).resolves.toMatchObject({ source: "environment" });
    await expect(service.resolveApiKey()).resolves.toBe("env-key");
  });

  it("has no key when the environment's is blank", async () => {
    const { service } = createService(" ");
    await expect(service.getStatus()).resolves.toMatchObject({ configured: false, source: "none" });
    await expect(service.resolveApiKey()).rejects.toThrow("ANTHROPIC_API_KEY");
  });

  it("tests the key by listing models, which is free", async () => {
    const { service, fetch } = createService("env-key");
    await expect(service.testConnection()).resolves.toEqual({ ok: true });
    const [url, init] = fetch.mock.calls[0]!;
    expect(url).toBe("https://api.anthropic.com/v1/models?limit=1");
    expect(init.headers["x-api-key"]).toBe("env-key");
  });

  it("reports a rejected key", async () => {
    const { service } = createService("env-key", { ok: false, status: 401 });
    await expect(service.testConnection()).rejects.toThrow("Claude API returned HTTP 401.");
  });
});
