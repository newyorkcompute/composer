import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import {
  ApiKeyCredentialStore,
  type SafeStorageAdapter,
} from "./api-key-credential-store";

const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const directory = await mkdtemp(
    path.join(os.tmpdir(), "composer-api-key-credentials-"),
  );
  tempDirs.push(directory);
  return directory;
}

function createFakeSafeStorage(): SafeStorageAdapter {
  return {
    isAsyncEncryptionAvailable: async () => true,
    encryptStringAsync: async (plainText: string) =>
      Buffer.from(`enc:${plainText}`, "utf8"),
    decryptStringAsync: async (encrypted: Buffer) => ({
      result: encrypted.toString("utf8").replace(/^enc:/, ""),
    }),
  };
}

afterEach(async () => {
  await Promise.all(
    tempDirs.splice(0).map((directory) =>
      rm(directory, { recursive: true, force: true }),
    ),
  );
});

describe("ApiKeyCredentialStore", () => {
  it("keeps each service's key apart", async () => {
    const directory = await makeTempDir();
    const gemini = new ApiKeyCredentialStore(
      directory,
      createFakeSafeStorage(),
      "gemini-credentials.json",
      "Gemini",
    );
    const claude = new ApiKeyCredentialStore(
      directory,
      createFakeSafeStorage(),
      "anthropic-credentials.json",
      "Claude",
    );
    await gemini.set("gem-secret");
    await claude.set("claude-secret");
    await gemini.remove();
    await expect(gemini.get()).resolves.toBeNull();
    await expect(claude.get()).resolves.toBe("claude-secret");
  });

  it("round-trips an encrypted API key", async () => {
    const store = new ApiKeyCredentialStore(
      await makeTempDir(),
      createFakeSafeStorage(),
      "gemini-credentials.json",
      "Gemini",
    );
    await store.set("gem-secret");
    await expect(store.get()).resolves.toBe("gem-secret");
    await store.remove();
    await expect(store.get()).resolves.toBeNull();
  });
});
