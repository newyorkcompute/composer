import { MusicNotConfiguredError } from "@composer/ai-music/errors";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ElevenLabsCredentialStore,
  type SafeStorageAdapter,
} from "./elevenlabs-credential-store";
import { ElevenLabsSettingsService } from "./elevenlabs-settings-service";

const tempDirectories: string[] = [];

async function createService(
  environmentKey = "",
  generateMusic = vi.fn(),
) {
  const directory = await mkdtemp(
    path.join(os.tmpdir(), "composer-elevenlabs-settings-"),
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
  const credentialStore = new ElevenLabsCredentialStore(
    directory,
    safeStorage,
  );
  return {
    credentialStore,
    generateMusic,
    service: new ElevenLabsSettingsService(credentialStore, {
      env: { ELEVENLABS_API_KEY: environmentKey },
      generateMusic,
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

describe("ElevenLabsSettingsService", () => {
  it("reports when no API key is configured", async () => {
    const { service } = await createService();

    await expect(service.getStatus()).resolves.toEqual({
      configured: false,
      source: "none",
      secureStorageAvailable: true,
    });
  });

  it("reports an environment key without exposing it", async () => {
    const { service } = await createService("env-secret");

    await expect(service.getStatus()).resolves.toEqual({
      configured: true,
      source: "environment",
      secureStorageAvailable: true,
    });
  });

  it("stores a key securely and falls back to the environment after removal", async () => {
    const { service } = await createService("env-secret");

    await expect(service.setApiKey(" stored-secret ")).resolves.toMatchObject({
      configured: true,
      source: "stored",
    });
    await expect(service.resolveApiKey()).resolves.toBe("stored-secret");
    await expect(service.removeApiKey()).resolves.toMatchObject({
      configured: true,
      source: "environment",
    });
    await expect(service.resolveApiKey()).resolves.toBe("env-secret");
  });

  it("throws a stable error when no key can be resolved", async () => {
    const { service } = await createService();
    await expect(service.resolveApiKey()).rejects.toBeInstanceOf(
      MusicNotConfiguredError,
    );
  });

  it("tests the resolved key with a minimum-duration generation", async () => {
    const generateMusic = vi.fn().mockResolvedValue({ audio: new Uint8Array([1]), metadata: {} });
    const { service } = await createService("env-secret", generateMusic);

    await expect(service.testConnection()).resolves.toEqual({ ok: true });
    expect(generateMusic).toHaveBeenCalledWith(
      {
        prompt:
          "A minimal warm ambient synthesizer pad with a clean ending.",
        musicLengthMs: 3_000,
        projectGeneration: 0,
        requestId: "00000000-0000-4000-8000-000000000099",
      },
      { env: { ELEVENLABS_API_KEY: "env-secret" } },
    );
  });
});
