import { MusicNotConfiguredError } from "@composer/ai-music/errors";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  ApiKeyCredentialStore,
  type SafeStorageAdapter,
} from "./api-key-credential-store";
import { GeminiSettingsService } from "./gemini-settings-service";

const tempDirectories: string[] = [];

async function createService(
  environmentKey = "",
  fetchImpl = vi.fn(),
) {
  const directory = await mkdtemp(
    path.join(os.tmpdir(), "composer-gemini-settings-"),
  );
  tempDirectories.push(directory);
  const safeStorage: SafeStorageAdapter = {
    isAsyncEncryptionAvailable: async () => true,
    encryptStringAsync: async (value) => Buffer.from(`encrypted:${value}`),
    decryptStringAsync: async (value) => ({
      result: value.toString().replace(/^encrypted:/, ""),
      shouldReEncrypt: false,
    }),
  };
  const credentialStore = new ApiKeyCredentialStore(
    directory,
    safeStorage,
    "gemini-credentials.json",
    "Gemini",
  );
  return {
    fetchImpl,
    service: new GeminiSettingsService(credentialStore, {
      env: { GEMINI_API_KEY: environmentKey },
      fetch: fetchImpl as unknown as typeof fetch,
    }),
  };
}

afterEach(async () => {
  await Promise.all(
    tempDirectories.splice(0).map((directory) =>
      rm(directory, { recursive: true, force: true }),
    ),
  );
});

describe("GeminiSettingsService", () => {
  it("prefers a stored key over the environment", async () => {
    const { service } = await createService("env-key");
    await service.setApiKey("stored-key");
    await expect(service.resolveApiKey()).resolves.toBe("stored-key");
    await expect(service.getStatus()).resolves.toMatchObject({
      configured: true,
      source: "stored",
    });
  });

  it("falls back to GEMINI_API_KEY", async () => {
    const { service } = await createService("env-key");
    await expect(service.resolveApiKey()).resolves.toBe("env-key");
    await expect(service.getStatus()).resolves.toMatchObject({
      configured: true,
      source: "environment",
    });
  });

  it("throws when no Gemini key is configured", async () => {
    const { service } = await createService("");
    await expect(service.resolveApiKey()).rejects.toBeInstanceOf(
      MusicNotConfiguredError,
    );
  });

  it("tests the connection without generating music", async () => {
    const fetchImpl = vi.fn().mockResolvedValue({ ok: true });
    const { service } = await createService("env-key", fetchImpl);
    await expect(service.testConnection()).resolves.toEqual({ ok: true });
    expect(fetchImpl).toHaveBeenCalledOnce();
    expect(String(fetchImpl.mock.calls[0]?.[0])).toContain("/v1beta/models");
  });
});
