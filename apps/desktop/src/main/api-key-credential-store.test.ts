import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  writeFile,
} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import {
  ApiKeyCredentialStore,
  ApiKeyCredentialStoreError,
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

function createFakeSafeStorage(options?: {
  available?: boolean;
}): SafeStorageAdapter {
  const available = options?.available ?? true;
  return {
    isAsyncEncryptionAvailable: async () => available,
    encryptStringAsync: async (plainText: string) =>
      Buffer.from(`enc:${plainText}`, "utf8"),
    decryptStringAsync: async (encrypted: Buffer) => {
      const text = encrypted.toString("utf8");
      if (!text.startsWith("enc:")) {
        throw new Error("invalid encrypted buffer");
      }
      return { result: text.slice(4), shouldReEncrypt: false };
    },
  };
}

function createStore(
  userDataDirectory: string,
  safeStorage: SafeStorageAdapter,
): ApiKeyCredentialStore {
  return new ApiKeyCredentialStore(
    userDataDirectory,
    safeStorage,
    "elevenlabs-credentials.json",
    "ElevenLabs",
  );
}

function credentialPath(userDataDirectory: string): string {
  return path.join(userDataDirectory, "elevenlabs-credentials.json");
}

afterEach(async () => {
  await Promise.all(
    tempDirs.splice(0).map((directory) =>
      rm(directory, { recursive: true, force: true }),
    ),
  );
});

describe("ApiKeyCredentialStore", () => {
  it("roundtrips an API key through encrypted storage", async () => {
    const userDataDirectory = await makeTempDir();
    const store = createStore(userDataDirectory, createFakeSafeStorage());

    await store.set("  sk-test-key-123  ");
    await expect(store.get()).resolves.toBe("sk-test-key-123");
  });

  it("keeps each service's key apart", async () => {
    const directory = await makeTempDir();
    const gemini = new ApiKeyCredentialStore(
      directory,
      createFakeSafeStorage(),
      "gemini-credentials.json",
      "Gemini",
    );
    const elevenLabs = createStore(directory, createFakeSafeStorage());

    await gemini.set("gem-secret");
    await elevenLabs.set("eleven-secret");
    await gemini.remove();

    await expect(gemini.get()).resolves.toBeNull();
    await expect(elevenLabs.get()).resolves.toBe("eleven-secret");
  });

  it("persists only encrypted data with no plaintext key material", async () => {
    const userDataDirectory = await makeTempDir();
    const apiKey = "sk-live-secret-value";
    const store = createStore(userDataDirectory, createFakeSafeStorage());

    await store.set(apiKey);

    const rawContents = await readFile(
      credentialPath(userDataDirectory),
      "utf8",
    );
    expect(rawContents).not.toContain(apiKey);
    expect(rawContents).toContain('"version":1');
    expect(rawContents).toMatch(/"encryptedPayload":"[^"]+"/);

    const parsed = JSON.parse(rawContents) as {
      version: number;
      encryptedPayload: string;
    };
    expect(parsed.version).toBe(1);
    expect(Buffer.from(parsed.encryptedPayload, "base64").toString("utf8")).toBe(
      `enc:${apiKey}`,
    );
  });

  it("returns null when credentials are missing", async () => {
    const userDataDirectory = await makeTempDir();
    const store = createStore(userDataDirectory, createFakeSafeStorage());

    await expect(store.get()).resolves.toBeNull();
  });

  it("removes stored credentials", async () => {
    const userDataDirectory = await makeTempDir();
    const store = createStore(userDataDirectory, createFakeSafeStorage());

    await store.set("sk-remove-me");
    await store.remove();

    await expect(store.get()).resolves.toBeNull();
    await expect(store.remove()).resolves.toBeUndefined();
  });

  it("rejects empty API keys on set", async () => {
    const userDataDirectory = await makeTempDir();
    const store = createStore(userDataDirectory, createFakeSafeStorage());

    await expect(store.set("   ")).rejects.toThrow(
      /must be a non-empty string/i,
    );
    await expect(store.set("   ")).rejects.toBeInstanceOf(
      ApiKeyCredentialStoreError,
    );
    await expect(store.get()).resolves.toBeNull();
  });

  it("refuses to set credentials when encryption is unavailable", async () => {
    const userDataDirectory = await makeTempDir();
    const store = createStore(userDataDirectory, createFakeSafeStorage({ available: false }));

    await expect(store.set("sk-no-encryption")).rejects.toThrow(
      /secure encryption is not available/i,
    );
    await expect(store.get()).resolves.toBeNull();
  });

  it("refuses to read credentials when encryption is unavailable", async () => {
    const userDataDirectory = await makeTempDir();
    const writableStore = createStore(userDataDirectory, createFakeSafeStorage());
    await writableStore.set("sk-existing");

    const unreadableStore = createStore(userDataDirectory, createFakeSafeStorage({ available: false }));

    await expect(unreadableStore.get()).rejects.toThrow(
      /secure encryption is not available/i,
    );
  });

  it("rejects malformed credential documents", async () => {
    const userDataDirectory = await makeTempDir();
    await writeFile(
      credentialPath(userDataDirectory),
      JSON.stringify({ version: 1 }),
      "utf8",
    );

    const store = createStore(userDataDirectory, createFakeSafeStorage());

    await expect(store.get()).rejects.toThrow(/missing required fields/i);
    await expect(store.get()).rejects.toBeInstanceOf(
      ApiKeyCredentialStoreError,
    );
  });

  it("rejects unsupported credential versions", async () => {
    const userDataDirectory = await makeTempDir();
    await writeFile(
      credentialPath(userDataDirectory),
      JSON.stringify({
        version: 99,
        encryptedPayload: Buffer.from("enc:legacy").toString("base64"),
      }),
      "utf8",
    );

    const store = createStore(userDataDirectory, createFakeSafeStorage());

    await expect(store.get()).rejects.toThrow(/unsupported.*version/i);
  });

  it("rejects undecryptable credential payloads without leaking secrets", async () => {
    const userDataDirectory = await makeTempDir();
    const secretPayload = "not-the-expected-prefix";
    await writeFile(
      credentialPath(userDataDirectory),
      JSON.stringify({
        version: 1,
        encryptedPayload: Buffer.from(secretPayload, "utf8").toString("base64"),
      }),
      "utf8",
    );

    const store = createStore(userDataDirectory, createFakeSafeStorage());

    await expect(store.get()).rejects.toThrow(/could not be decrypted/i);
    await expect(store.get()).rejects.not.toThrow(secretPayload);
  });

  it("cleans up temporary files when atomic rename fails", async () => {
    const userDataDirectory = await makeTempDir();
    const store = createStore(userDataDirectory, createFakeSafeStorage());
    const targetPath = credentialPath(userDataDirectory);
    await mkdir(targetPath);

    await expect(store.set("sk-atomic-failure")).rejects.toThrow();

    const entries = await readdir(userDataDirectory);
    expect(
      entries.filter((entry) => entry.includes(".tmp-")),
    ).toEqual([]);
  });

  it("re-encrypts stored credentials on disk when shouldReEncrypt is true", async () => {
    const userDataDirectory = await makeTempDir();
    let keyVersion = 1;
    const safeStorage: SafeStorageAdapter = {
      isAsyncEncryptionAvailable: async () => true,
      encryptStringAsync: async (plainText: string) =>
        Buffer.from(`v${keyVersion}:${plainText}`, "utf8"),
      decryptStringAsync: async (encrypted: Buffer) => {
        const text = encrypted.toString("utf8");
        if (text.startsWith("v1:")) {
          return { result: text.slice(3), shouldReEncrypt: keyVersion > 1 };
        }
        if (text.startsWith("v2:")) {
          return { result: text.slice(3), shouldReEncrypt: false };
        }
        throw new Error("invalid encrypted buffer");
      },
    };
    const store = createStore(userDataDirectory, safeStorage);

    await store.set("sk-rotate-me");
    keyVersion = 2;

    await expect(store.get()).resolves.toBe("sk-rotate-me");

    const rewritten = JSON.parse(
      await readFile(credentialPath(userDataDirectory), "utf8"),
    ) as { version: number; encryptedPayload: string };
    expect(
      Buffer.from(rewritten.encryptedPayload, "base64").toString("utf8"),
    ).toBe("v2:sk-rotate-me");
  });

  it("does not clobber a concurrent update during shouldReEncrypt rewrite", async () => {
    const userDataDirectory = await makeTempDir();
    let releaseDecrypt!: () => void;
    const decryptStarted = new Promise<void>((resolve) => {
      releaseDecrypt = resolve;
    });
    let allowDecryptFinish!: () => void;
    const decryptGate = new Promise<void>((resolve) => {
      allowDecryptFinish = resolve;
    });

    let firstDecrypt = true;
    const safeStorage: SafeStorageAdapter = {
      isAsyncEncryptionAvailable: async () => true,
      encryptStringAsync: async (plainText: string) =>
        Buffer.from(`enc:${plainText}`, "utf8"),
      decryptStringAsync: async (encrypted: Buffer) => {
        const text = encrypted.toString("utf8");
        if (firstDecrypt) {
          firstDecrypt = false;
          releaseDecrypt();
          await decryptGate;
          return { result: text.slice(4), shouldReEncrypt: true };
        }
        return { result: text.slice(4), shouldReEncrypt: false };
      },
    };
    const store = createStore(userDataDirectory, safeStorage);

    await store.set("sk-old");
    const readPromise = store.get();
    await decryptStarted;
    await store.set("sk-new");
    allowDecryptFinish();

    await expect(readPromise).resolves.toBe("sk-old");
    await expect(store.get()).resolves.toBe("sk-new");
  });
});
