import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  DEFAULT_OPENAI_BASE_URL,
  DEFAULT_OPENAI_MODEL,
} from "../shared/openai-settings";
import {
  OpenAiCredentialStore,
  type SafeStorageAdapter,
} from "./openai-credential-store";
import {
  OpenAiConnectionTestError,
  OpenAiNotConfiguredError,
  OpenAiSettingsService,
  STORED_OPENAI_CREDENTIAL_READ_ERROR,
} from "./openai-settings-service";

const tempDirectories: string[] = [];

async function createService(options?: {
  env?: {
    OPENAI_API_KEY?: string;
    OPENAI_BASE_URL?: string;
    OPENAI_MODEL?: string;
  };
  fetch?: typeof fetch;
  connectionTestTimeoutMs?: number;
}) {
  const directory = await mkdtemp(
    path.join(os.tmpdir(), "composer-openai-settings-"),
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
  const credentialStore = new OpenAiCredentialStore(directory, safeStorage);
  return {
    credentialStore,
    service: new OpenAiSettingsService(credentialStore, {
      ...options,
      env: {
        OPENAI_API_KEY: "",
        OPENAI_BASE_URL: "",
        OPENAI_MODEL: "",
        ...options?.env,
      },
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

describe("OpenAiSettingsService", () => {
  it("reports when no API key is configured", async () => {
    const { service } = await createService();

    await expect(service.getStatus()).resolves.toEqual({
      configured: false,
      source: "none",
      secureStorageAvailable: true,
      baseURL: DEFAULT_OPENAI_BASE_URL,
      model: DEFAULT_OPENAI_MODEL,
      customBaseUrl: false,
    });
  });

  it("reports an environment key without exposing it", async () => {
    const { service } = await createService({
      env: { OPENAI_API_KEY: "env-secret" },
    });

    await expect(service.getStatus()).resolves.toEqual({
      configured: true,
      source: "environment",
      secureStorageAvailable: true,
      baseURL: DEFAULT_OPENAI_BASE_URL,
      model: DEFAULT_OPENAI_MODEL,
      customBaseUrl: false,
    });
  });

  it("prefers stored config over environment and falls back after removal", async () => {
    const { service } = await createService({
      env: {
        OPENAI_API_KEY: "env-secret",
        OPENAI_BASE_URL: "https://env.example.com/v1",
        OPENAI_MODEL: "env-model",
      },
    });

    await expect(
      service.setConfig({
        apiKey: " stored-secret ",
        baseURL: "https://proxy.example.com/v1/",
        model: "stored-model",
      }),
    ).resolves.toMatchObject({
      configured: true,
      source: "stored",
      model: "stored-model",
      customBaseUrl: true,
    });
    await expect(service.resolveConfig()).resolves.toEqual({
      apiKey: "stored-secret",
      baseURL: "https://proxy.example.com/v1",
      model: "stored-model",
    });
    await expect(service.removeConfig()).resolves.toMatchObject({
      configured: true,
      source: "environment",
      baseURL: "https://env.example.com/v1",
      model: "env-model",
      customBaseUrl: true,
    });
    await expect(service.resolveConfig()).resolves.toEqual({
      apiKey: "env-secret",
      baseURL: "https://env.example.com/v1",
      model: "env-model",
    });
  });

  it("reports malformed environment configuration without treating it as configured", async () => {
    const { service } = await createService({
      env: {
        OPENAI_API_KEY: "env-secret",
        OPENAI_BASE_URL: "http://evil.example.com/v1",
      },
    });

    await expect(service.getStatus()).resolves.toMatchObject({
      configured: false,
      source: "none",
      configurationError: "Environment OPENAI_BASE_URL is invalid.",
    });
    await expect(service.resolveConfig()).rejects.toBeInstanceOf(
      OpenAiNotConfiguredError,
    );
  });

  it("tests connection with GET /models, no redirects, and safe errors", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      body: { cancel: vi.fn().mockResolvedValue(undefined) },
    });
    const { service } = await createService({
      env: { OPENAI_API_KEY: "sk-test" },
      fetch: fetchMock,
    });

    await expect(service.testConnection()).resolves.toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledWith(
      `${DEFAULT_OPENAI_BASE_URL}/models`,
      expect.objectContaining({
        method: "GET",
        redirect: "manual",
        headers: { Authorization: "Bearer sk-test" },
      }),
    );
  });

  it("maps auth failures to actionable errors without leaking the key", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: false,
      status: 401,
      body: { cancel: vi.fn().mockResolvedValue(undefined) },
    });
    const { service } = await createService({
      env: { OPENAI_API_KEY: "sk-leak-me" },
      fetch: fetchMock,
    });

    await expect(service.testConnection()).rejects.toThrow(
      /rejected the api key/i,
    );
    await expect(service.testConnection()).rejects.not.toThrow(/sk-leak-me/);
  });

  it("maps timeouts to safe messages", async () => {
    const fetchMock = vi
      .fn()
      .mockImplementation(
        () =>
          new Promise((_resolve, reject) => {
            const error = new Error("aborted");
            error.name = "AbortError";
            reject(error);
          }),
      );
    const { service } = await createService({
      env: { OPENAI_API_KEY: "sk-test" },
      fetch: fetchMock,
      connectionTestTimeoutMs: 1,
    });

    await expect(service.testConnection()).rejects.toBeInstanceOf(
      OpenAiConnectionTestError,
    );
    await expect(service.testConnection()).rejects.toThrow(/timed out/i);
  });

  it("serializes concurrent connection tests", async () => {
    let inFlight = 0;
    let maxInFlight = 0;
    const fetchMock = vi.fn().mockImplementation(async () => {
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise((resolve) => setTimeout(resolve, 10));
      inFlight -= 1;
      return {
        ok: true,
        status: 200,
        body: { cancel: vi.fn().mockResolvedValue(undefined) },
      };
    });
    const { service } = await createService({
      env: { OPENAI_API_KEY: "sk-test" },
      fetch: fetchMock,
    });

    const [first, second] = await Promise.all([
      service.testConnection(),
      service.testConnection(),
    ]);

    expect(first).toEqual({ ok: true });
    expect(second).toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(maxInFlight).toBe(1);
  });

  it("preserves stored endpoint and model on key-only saves", async () => {
    const { service } = await createService();

    await service.setConfig({
      apiKey: "stored-secret",
      baseURL: "https://proxy.example.com/v1",
      model: "stored-model",
    });

    await expect(
      service.setConfig({
        apiKey: "rotated-secret",
      }),
    ).resolves.toMatchObject({
      configured: true,
      source: "stored",
      baseURL: "https://proxy.example.com/v1",
      model: "stored-model",
      customBaseUrl: true,
    });
    await expect(service.resolveConfig()).resolves.toEqual({
      apiKey: "rotated-secret",
      baseURL: "https://proxy.example.com/v1",
      model: "stored-model",
    });
  });

  it("resets optional fields when explicit defaults are saved", async () => {
    const { service } = await createService();

    await service.setConfig({
      apiKey: "stored-secret",
      baseURL: "https://proxy.example.com/v1",
      model: "stored-model",
    });

    await expect(
      service.setConfig({
        apiKey: "stored-secret",
        baseURL: DEFAULT_OPENAI_BASE_URL,
        model: DEFAULT_OPENAI_MODEL,
      }),
    ).resolves.toMatchObject({
      baseURL: DEFAULT_OPENAI_BASE_URL,
      model: DEFAULT_OPENAI_MODEL,
      customBaseUrl: false,
    });
    await expect(service.resolveConfig()).resolves.toEqual({
      apiKey: "stored-secret",
      baseURL: DEFAULT_OPENAI_BASE_URL,
      model: DEFAULT_OPENAI_MODEL,
    });
  });

  it("treats customBaseUrl as a comparison to the default endpoint", async () => {
    const { service } = await createService();

    await service.setConfig({
      apiKey: "stored-secret",
      baseURL: DEFAULT_OPENAI_BASE_URL,
    });

    await expect(service.getStatus()).resolves.toMatchObject({
      baseURL: DEFAULT_OPENAI_BASE_URL,
      customBaseUrl: false,
    });
  });

  it("reports corrupt stored credentials without falling back to environment", async () => {
    const directory = await mkdtemp(
      path.join(os.tmpdir(), "composer-openai-corrupt-"),
    );
    tempDirectories.push(directory);
    const store = new OpenAiCredentialStore(directory, {
      isAsyncEncryptionAvailable: async () => true,
      encryptStringAsync: async (value) => Buffer.from(`encrypted:${value}`),
      decryptStringAsync: async (value) => ({
        result: value.toString().replace(/^encrypted:/, ""),
        shouldReEncrypt: false,
      }),
    });
    await writeFile(
      path.join(directory, "openai-credentials.json"),
      "{not-json",
      "utf8",
    );
    const service = new OpenAiSettingsService(store, {
      env: {
        OPENAI_API_KEY: "env-secret",
        OPENAI_BASE_URL: "https://env.example.com/v1",
        OPENAI_MODEL: "",
      },
    });

    await expect(service.getStatus()).resolves.toMatchObject({
      configured: false,
      source: "stored",
      configurationError: STORED_OPENAI_CREDENTIAL_READ_ERROR,
    });
    await expect(service.resolveConfig()).rejects.toThrow(
      STORED_OPENAI_CREDENTIAL_READ_ERROR,
    );
    await expect(service.resolveConfig()).rejects.not.toThrow(/env-secret/);

    await expect(
      service.setConfig({ apiKey: "sk-recovered" }),
    ).resolves.toMatchObject({
      configured: true,
      source: "stored",
    });
    await expect(service.resolveConfig()).resolves.toEqual({
      apiKey: "sk-recovered",
      baseURL: DEFAULT_OPENAI_BASE_URL,
      model: DEFAULT_OPENAI_MODEL,
    });
  });

  it("rejects invalid environment API keys without treating them as configured", async () => {
    const { service } = await createService({
      env: { OPENAI_API_KEY: "x".repeat(600) },
    });

    await expect(service.getStatus()).resolves.toMatchObject({
      configured: false,
      source: "none",
      configurationError: "Environment OPENAI_API_KEY is invalid.",
    });
    await expect(service.resolveConfig()).rejects.toBeInstanceOf(
      OpenAiNotConfiguredError,
    );
  });

  it("cannot merge unknown optional fields after corrupt stored credentials", async () => {
    const directory = await mkdtemp(
      path.join(os.tmpdir(), "composer-openai-corrupt-merge-"),
    );
    tempDirectories.push(directory);
    const store = new OpenAiCredentialStore(directory, {
      isAsyncEncryptionAvailable: async () => true,
      encryptStringAsync: async (value) => Buffer.from(`encrypted:${value}`),
      decryptStringAsync: async (value) => ({
        result: value.toString().replace(/^encrypted:/, ""),
        shouldReEncrypt: false,
      }),
    });
    await writeFile(
      path.join(directory, "openai-credentials.json"),
      "{not-json",
      "utf8",
    );
    const service = new OpenAiSettingsService(store);

    await service.setConfig({ apiKey: "sk-recovered" });
    await expect(service.resolveConfig()).resolves.toEqual({
      apiKey: "sk-recovered",
      baseURL: DEFAULT_OPENAI_BASE_URL,
      model: DEFAULT_OPENAI_MODEL,
    });
  });
});
