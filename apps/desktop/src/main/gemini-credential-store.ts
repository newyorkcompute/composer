import { randomUUID } from "node:crypto";
import { constants } from "node:fs";
import {
  access,
  mkdir,
  open,
  readFile,
  rename,
  rm,
  unlink,
  type FileHandle,
} from "node:fs/promises";
import path from "node:path";

export const GEMINI_CREDENTIALS_FILENAME = "gemini-credentials.json";
export const GEMINI_CREDENTIALS_VERSION = 1;

export type SafeStorageAdapter = {
  isAsyncEncryptionAvailable(): Promise<boolean>;
  encryptStringAsync(plainText: string): Promise<Buffer>;
  decryptStringAsync(encrypted: Buffer): Promise<{
    result: string;
    shouldReEncrypt?: boolean;
  }>;
};

export class GeminiCredentialStoreError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GeminiCredentialStoreError";
  }
}

type StoredCredentialsDocument = {
  version: number;
  encryptedPayload: string;
};

function credentialFilePath(userDataDirectory: string): string {
  return path.join(userDataDirectory, GEMINI_CREDENTIALS_FILENAME);
}

async function assertEncryptionAvailable(
  safeStorage: SafeStorageAdapter,
): Promise<void> {
  if (!(await safeStorage.isAsyncEncryptionAvailable())) {
    throw new GeminiCredentialStoreError(
      "Secure encryption is not available.",
    );
  }
}

function parseStoredCredentialsDocument(
  rawContents: string,
): StoredCredentialsDocument {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawContents);
  } catch {
    throw new GeminiCredentialStoreError(
      "Gemini credentials file is missing required fields.",
    );
  }

  if (
    typeof parsed !== "object" ||
    parsed === null ||
    typeof (parsed as StoredCredentialsDocument).version !== "number" ||
    typeof (parsed as StoredCredentialsDocument).encryptedPayload !== "string" ||
    !(parsed as StoredCredentialsDocument).encryptedPayload
  ) {
    throw new GeminiCredentialStoreError(
      "Gemini credentials file is missing required fields.",
    );
  }

  const document = parsed as StoredCredentialsDocument;
  if (document.version !== GEMINI_CREDENTIALS_VERSION) {
    throw new GeminiCredentialStoreError(
      "Unsupported Gemini credentials version.",
    );
  }

  return document;
}

async function fileExists(filePath: string): Promise<boolean> {
  try {
    await access(filePath);
    return true;
  } catch {
    return false;
  }
}

export class GeminiCredentialStore {
  private readonly credentialPath: string;
  private writeChain: Promise<void> = Promise.resolve();

  constructor(
    private readonly userDataDirectory: string,
    private readonly safeStorage: SafeStorageAdapter,
  ) {
    this.credentialPath = credentialFilePath(userDataDirectory);
  }

  isEncryptionAvailable(): Promise<boolean> {
    return this.safeStorage.isAsyncEncryptionAvailable();
  }

  async get(): Promise<string | null> {
    if (!(await fileExists(this.credentialPath))) {
      return null;
    }

    await assertEncryptionAvailable(this.safeStorage);

    const rawContents = await readFile(this.credentialPath, "utf8");
    const document = parseStoredCredentialsDocument(rawContents);

    let encryptedBuffer: Buffer;
    try {
      encryptedBuffer = Buffer.from(document.encryptedPayload, "base64");
    } catch {
      throw new GeminiCredentialStoreError(
        "Stored Gemini credentials could not be decrypted.",
      );
    }

    if (encryptedBuffer.length === 0) {
      throw new GeminiCredentialStoreError(
        "Stored Gemini credentials could not be decrypted.",
      );
    }

    let decrypted: { result: string; shouldReEncrypt?: boolean };
    try {
      decrypted = await this.safeStorage.decryptStringAsync(encryptedBuffer);
    } catch {
      throw new GeminiCredentialStoreError(
        "Stored Gemini credentials could not be decrypted.",
      );
    }

    if (decrypted.shouldReEncrypt) {
      await this.reEncryptIfUnchanged(rawContents, decrypted.result).catch(
        () => undefined,
      );
    }

    return decrypted.result;
  }

  async set(apiKey: string): Promise<void> {
    const trimmedApiKey = apiKey.trim();
    if (!trimmedApiKey) {
      throw new GeminiCredentialStoreError(
        "Gemini API key must be a non-empty string.",
      );
    }

    await assertEncryptionAvailable(this.safeStorage);

    const encryptedPayload = (
      await this.safeStorage.encryptStringAsync(trimmedApiKey)
    ).toString("base64");
    const document: StoredCredentialsDocument = {
      version: GEMINI_CREDENTIALS_VERSION,
      encryptedPayload,
    };
    const contents = JSON.stringify(document);

    await this.runExclusiveWrite(async () => {
      await mkdir(this.userDataDirectory, { recursive: true });
      await this.atomicWrite(contents);
    });
  }

  async remove(): Promise<void> {
    await this.runExclusiveWrite(async () => {
      if (!(await fileExists(this.credentialPath))) {
        return;
      }

      await unlink(this.credentialPath);
    });
  }

  private async reEncryptIfUnchanged(
    expectedRawContents: string,
    plainText: string,
  ): Promise<void> {
    await this.runExclusiveWrite(async () => {
      if (!(await fileExists(this.credentialPath))) {
        return;
      }
      const currentContents = await readFile(this.credentialPath, "utf8");
      if (currentContents !== expectedRawContents) {
        return;
      }
      if (!(await this.safeStorage.isAsyncEncryptionAvailable())) {
        return;
      }
      const encryptedPayload = (
        await this.safeStorage.encryptStringAsync(plainText)
      ).toString("base64");
      const document: StoredCredentialsDocument = {
        version: GEMINI_CREDENTIALS_VERSION,
        encryptedPayload,
      };
      await mkdir(this.userDataDirectory, { recursive: true });
      await this.atomicWrite(JSON.stringify(document));
    });
  }

  private runExclusiveWrite(operation: () => Promise<void>): Promise<void> {
    const next = this.writeChain.then(operation, operation);
    this.writeChain = next.catch(() => undefined);
    return next;
  }

  private async atomicWrite(contents: string): Promise<void> {
    const temporaryPath = `${this.credentialPath}.tmp-${randomUUID()}`;
    let temporaryHandle: FileHandle | null = null;
    let temporaryCreated = false;

    try {
      temporaryHandle = await open(
        temporaryPath,
        constants.O_WRONLY |
          constants.O_CREAT |
          constants.O_EXCL |
          constants.O_NOFOLLOW,
        0o600,
      );
      temporaryCreated = true;
      await temporaryHandle.writeFile(contents, "utf8");
      await temporaryHandle.close();
      temporaryHandle = null;
      await rename(temporaryPath, this.credentialPath);
      temporaryCreated = false;
    } finally {
      await temporaryHandle?.close().catch(() => undefined);
      if (temporaryCreated) {
        await rm(temporaryPath, { force: true }).catch(() => undefined);
      }
    }
  }
}
