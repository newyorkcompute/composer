import {
  chmod,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import {
  OPENAI_CREDENTIALS_FILENAME,
  OPENAI_CREDENTIALS_VERSION,
  OpenAiCredentialStore,
  type SafeStorageAdapter,
} from "./openai-credential-store";

const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const directory = await mkdtemp(
    path.join(os.tmpdir(), "composer-openai-credentials-"),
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

function credentialPath(userDataDirectory: string): string {
  return path.join(userDataDirectory, OPENAI_CREDENTIALS_FILENAME);
}

afterEach(async () => {
  await Promise.all(
    tempDirs.splice(0).map((directory) =>
      rm(directory, { recursive: true, force: true }),
    ),
  );
});

describe("OpenAiCredentialStore", () => {
  it("roundtrips encrypted config without persisting plaintext", async () => {
    const userDataDirectory = await makeTempDir();
    const store = new OpenAiCredentialStore(
      userDataDirectory,
      createFakeSafeStorage(),
    );
    const config = {
      apiKey: "sk-test-key-123",
      baseURL: "https://proxy.example.com/v1",
      model: "gpt-5.4-mini",
    };

    await store.set(config);
    await expect(store.get()).resolves.toEqual(config);

    const rawContents = await readFile(
      credentialPath(userDataDirectory),
      "utf8",
    );
    expect(rawContents).not.toContain("sk-test-key-123");
    expect(rawContents).toContain('"version":1');
  });

  it("returns null when credentials are missing", async () => {
    const userDataDirectory = await makeTempDir();
    const store = new OpenAiCredentialStore(
      userDataDirectory,
      createFakeSafeStorage(),
    );

    await expect(store.get()).resolves.toBeNull();
  });

  it("removes stored credentials", async () => {
    const userDataDirectory = await makeTempDir();
    const store = new OpenAiCredentialStore(
      userDataDirectory,
      createFakeSafeStorage(),
    );

    await store.set({ apiKey: "sk-remove-me" });
    await store.remove();

    await expect(store.get()).resolves.toBeNull();
  });

  it("rejects empty API keys on set", async () => {
    const userDataDirectory = await makeTempDir();
    const store = new OpenAiCredentialStore(
      userDataDirectory,
      createFakeSafeStorage(),
    );

    await expect(store.set({ apiKey: "   " })).rejects.toThrow();
  });

  it("refuses to set credentials when encryption is unavailable", async () => {
    const userDataDirectory = await makeTempDir();
    const store = new OpenAiCredentialStore(
      userDataDirectory,
      createFakeSafeStorage({ available: false }),
    );

    await expect(store.set({ apiKey: "sk-no-encryption" })).rejects.toThrow(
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

    const store = new OpenAiCredentialStore(
      userDataDirectory,
      createFakeSafeStorage(),
    );

    await expect(store.get()).rejects.toThrow(/missing required fields/i);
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

    const store = new OpenAiCredentialStore(
      userDataDirectory,
      createFakeSafeStorage(),
    );

    await expect(store.get()).rejects.toThrow(/unsupported.*version/i);
  });

  it("rejects undecryptable credential payloads without leaking secrets", async () => {
    const userDataDirectory = await makeTempDir();
    const secretPayload = "not-the-expected-prefix";
    await writeFile(
      credentialPath(userDataDirectory),
      JSON.stringify({
        version: OPENAI_CREDENTIALS_VERSION,
        encryptedPayload: Buffer.from(secretPayload, "utf8").toString("base64"),
      }),
      "utf8",
    );

    const store = new OpenAiCredentialStore(
      userDataDirectory,
      createFakeSafeStorage(),
    );

    await expect(store.get()).rejects.toThrow(/could not be decrypted/i);
    await expect(store.get()).rejects.not.toThrow(secretPayload);
    await expect(store.hasStoredCredentialFile()).resolves.toBe(true);
  });

  it("rejects reading credential files through a symlink", async () => {
    const userDataDirectory = await makeTempDir();
    const outside = await makeTempDir();
    const validDocument = JSON.stringify({
      version: OPENAI_CREDENTIALS_VERSION,
      encryptedPayload: Buffer.from(
        `enc:${JSON.stringify({ apiKey: "sk-symlink" })}`,
        "utf8",
      ).toString("base64"),
    });
    await writeFile(path.join(outside, "real.json"), validDocument, "utf8");
    await symlink(path.join(outside, "real.json"), credentialPath(userDataDirectory));

    const store = new OpenAiCredentialStore(
      userDataDirectory,
      createFakeSafeStorage(),
    );

    await expect(store.get()).rejects.toThrow(/invalid/i);
    await expect(store.hasStoredCredentialFile()).resolves.toBe(true);
  });

  it("rejects oversized credential documents", async () => {
    const userDataDirectory = await makeTempDir();
    await writeFile(
      credentialPath(userDataDirectory),
      "x".repeat(20_000),
      "utf8",
    );

    const store = new OpenAiCredentialStore(
      userDataDirectory,
      createFakeSafeStorage(),
    );

    await expect(store.get()).rejects.toThrow(/invalid/i);
  });

  // Root ignores file permissions, so this can only run as a normal user.
  it.skipIf(process.getuid?.() === 0)("rejects unreadable credential files with safe errors", async () => {
    const userDataDirectory = await makeTempDir();
    await writeFile(
      credentialPath(userDataDirectory),
      JSON.stringify({
        version: OPENAI_CREDENTIALS_VERSION,
        encryptedPayload: Buffer.from("enc:{}").toString("base64"),
      }),
      "utf8",
    );
    await chmod(credentialPath(userDataDirectory), 0o000);

    const store = new OpenAiCredentialStore(
      userDataDirectory,
      createFakeSafeStorage(),
    );

    try {
      await expect(store.get()).rejects.toThrow(/invalid/i);
      await expect(store.hasStoredCredentialFile()).resolves.toBe(true);
    } finally {
      await chmod(credentialPath(userDataDirectory), 0o600).catch(() => undefined);
    }
  });

  it("cleans up temporary files when atomic rename fails", async () => {
    const userDataDirectory = await makeTempDir();
    const store = new OpenAiCredentialStore(
      userDataDirectory,
      createFakeSafeStorage(),
    );
    const targetPath = credentialPath(userDataDirectory);
    await mkdir(targetPath);

    await expect(store.set({ apiKey: "sk-atomic-failure" })).rejects.toThrow();

    const entries = await readdir(userDataDirectory);
    expect(entries.filter((entry) => entry.includes(".tmp-"))).toEqual([]);
  });

  it("rejects replacing the credential file with a symlink", async () => {
    const userDataDirectory = await makeTempDir();
    const outside = await makeTempDir();
    const store = new OpenAiCredentialStore(
      userDataDirectory,
      createFakeSafeStorage(),
    );
    await store.set({ apiKey: "sk-existing" });

    const targetPath = credentialPath(userDataDirectory);
    await rm(targetPath);
    await symlink(path.join(outside, "leak.txt"), targetPath);
    await writeFile(path.join(outside, "leak.txt"), "{}", "utf8");

    await expect(store.set({ apiKey: "sk-replace" })).rejects.toThrow(
      /could not be saved securely/i,
    );
  });

  it("serializes concurrent writes and removes", async () => {
    const userDataDirectory = await makeTempDir();
    const store = new OpenAiCredentialStore(
      userDataDirectory,
      createFakeSafeStorage(),
    );

    await Promise.all([
      store.set({ apiKey: "sk-one" }),
      store.set({ apiKey: "sk-two" }),
      store.remove(),
      store.set({ apiKey: "sk-final" }),
    ]);

    await expect(store.get()).resolves.toEqual({ apiKey: "sk-final" });
  });

  it("re-encrypts stored config on disk when shouldReEncrypt is true", async () => {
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
    const store = new OpenAiCredentialStore(userDataDirectory, safeStorage);
    const config = { apiKey: "sk-rotate-me", model: "gpt-5.4-mini" };

    await store.set(config);
    keyVersion = 2;

    await expect(store.get()).resolves.toEqual(config);

    const rewritten = JSON.parse(
      await readFile(credentialPath(userDataDirectory), "utf8"),
    ) as { version: number; encryptedPayload: string };
    expect(
      Buffer.from(rewritten.encryptedPayload, "base64").toString("utf8"),
    ).toBe(`v2:${JSON.stringify(config)}`);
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
    const store = new OpenAiCredentialStore(userDataDirectory, safeStorage);

    await store.set({ apiKey: "sk-old" });
    const readPromise = store.get();
    await decryptStarted;
    await store.set({ apiKey: "sk-new" });
    allowDecryptFinish();

    await expect(readPromise).resolves.toEqual({ apiKey: "sk-old" });
    await expect(store.get()).resolves.toEqual({ apiKey: "sk-new" });
  });
});
