import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import {
  GeminiCredentialStore,
  type SafeStorageAdapter,
} from "./gemini-credential-store";

const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const directory = await mkdtemp(
    path.join(os.tmpdir(), "composer-gemini-credentials-"),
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

describe("GeminiCredentialStore", () => {
  it("round-trips an encrypted API key", async () => {
    const store = new GeminiCredentialStore(
      await makeTempDir(),
      createFakeSafeStorage(),
    );
    await store.set("gem-secret");
    await expect(store.get()).resolves.toBe("gem-secret");
    await store.remove();
    await expect(store.get()).resolves.toBeNull();
  });
});
