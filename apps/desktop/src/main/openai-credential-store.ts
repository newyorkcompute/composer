import { randomUUID } from "node:crypto";
import { constants } from "node:fs";
import {
  access,
  lstat,
  mkdir,
  open,
  rename,
  rm,
  unlink,
  type FileHandle,
} from "node:fs/promises";
import path from "node:path";

import {
  openAiStoredConfigSchema,
  type OpenAiStoredConfig,
} from "../shared/openai-settings";

export const OPENAI_CREDENTIALS_FILENAME = "openai-credentials.json";
export const OPENAI_CREDENTIALS_VERSION = 1;
export const MAX_OPENAI_CREDENTIALS_DOCUMENT_BYTES = 16_384;
export const MAX_OPENAI_ENCRYPTED_PAYLOAD_BYTES = 8_192;

export type SafeStorageAdapter = {
  isAsyncEncryptionAvailable(): Promise<boolean>;
  encryptStringAsync(plainText: string): Promise<Buffer>;
  decryptStringAsync(encrypted: Buffer): Promise<{
    result: string;
    shouldReEncrypt?: boolean;
  }>;
};

export class OpenAiCredentialStoreError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "OpenAiCredentialStoreError";
  }
}

type StoredCredentialsDocument = {
  version: number;
  encryptedPayload: string;
};

function credentialFilePath(userDataDirectory: string): string {
  return path.join(userDataDirectory, OPENAI_CREDENTIALS_FILENAME);
}

function isEnoent(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as NodeJS.ErrnoException).code === "ENOENT"
  );
}

async function assertEncryptionAvailable(
  safeStorage: SafeStorageAdapter,
): Promise<void> {
  if (!(await safeStorage.isAsyncEncryptionAvailable())) {
    throw new OpenAiCredentialStoreError(
      "Secure encryption is not available.",
    );
  }
}

function parseStoredCredentialsDocument(
  rawContents: string,
): StoredCredentialsDocument {
  if (rawContents.length > MAX_OPENAI_CREDENTIALS_DOCUMENT_BYTES) {
    throw new OpenAiCredentialStoreError(
      "OpenAI credentials file is invalid.",
    );
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawContents);
  } catch {
    throw new OpenAiCredentialStoreError(
      "OpenAI credentials file is missing required fields.",
    );
  }

  if (
    typeof parsed !== "object" ||
    parsed === null ||
    typeof (parsed as StoredCredentialsDocument).version !== "number" ||
    typeof (parsed as StoredCredentialsDocument).encryptedPayload !==
      "string" ||
    !(parsed as StoredCredentialsDocument).encryptedPayload
  ) {
    throw new OpenAiCredentialStoreError(
      "OpenAI credentials file is missing required fields.",
    );
  }

  const document = parsed as StoredCredentialsDocument;
  if (document.version !== OPENAI_CREDENTIALS_VERSION) {
    throw new OpenAiCredentialStoreError(
      "Unsupported OpenAI credentials version.",
    );
  }

  if (document.encryptedPayload.length > MAX_OPENAI_ENCRYPTED_PAYLOAD_BYTES) {
    throw new OpenAiCredentialStoreError(
      "OpenAI credentials file is invalid.",
    );
  }

  return document;
}

function parseDecryptedConfig(plainText: string): OpenAiStoredConfig {
  if (plainText.length > MAX_OPENAI_ENCRYPTED_PAYLOAD_BYTES) {
    throw new OpenAiCredentialStoreError(
      "Stored OpenAI credentials could not be decrypted.",
    );
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(plainText);
  } catch {
    throw new OpenAiCredentialStoreError(
      "Stored OpenAI credentials could not be decrypted.",
    );
  }

  const result = openAiStoredConfigSchema.safeParse(parsed);
  if (!result.success) {
    throw new OpenAiCredentialStoreError(
      "Stored OpenAI credentials could not be decrypted.",
    );
  }

  return result.data;
}

async function fileExists(filePath: string): Promise<boolean> {
  try {
    await access(filePath);
    return true;
  } catch {
    return false;
  }
}

async function assertSafeFinalPath(filePath: string): Promise<void> {
  const stats = await lstat(filePath);
  if (!stats.isFile()) {
    throw new OpenAiCredentialStoreError(
      "OpenAI credentials could not be saved securely.",
    );
  }
}

export class OpenAiCredentialStore {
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

  async hasStoredCredentialFile(): Promise<boolean> {
    try {
      const handle = await open(
        this.credentialPath,
        constants.O_RDONLY | constants.O_NOFOLLOW,
      );
      await handle.close();
      return true;
    } catch (error) {
      if (isEnoent(error)) {
        return false;
      }
      try {
        await access(this.credentialPath);
        return true;
      } catch {
        return false;
      }
    }
  }

  async get(): Promise<OpenAiStoredConfig | null> {
    const rawContents = await this.readCredentialDocument();
    if (rawContents === null) {
      return null;
    }

    await assertEncryptionAvailable(this.safeStorage);

    const document = parseStoredCredentialsDocument(rawContents);

    let encryptedBuffer: Buffer;
    try {
      encryptedBuffer = Buffer.from(document.encryptedPayload, "base64");
    } catch {
      throw new OpenAiCredentialStoreError(
        "Stored OpenAI credentials could not be decrypted.",
      );
    }

    if (
      encryptedBuffer.length === 0 ||
      encryptedBuffer.length > MAX_OPENAI_ENCRYPTED_PAYLOAD_BYTES
    ) {
      throw new OpenAiCredentialStoreError(
        "Stored OpenAI credentials could not be decrypted.",
      );
    }

    let plainText: string;
    let shouldReEncrypt: boolean;
    try {
      const decrypted =
        await this.safeStorage.decryptStringAsync(encryptedBuffer);
      plainText = decrypted.result;
      shouldReEncrypt = decrypted.shouldReEncrypt === true;
    } catch {
      throw new OpenAiCredentialStoreError(
        "Stored OpenAI credentials could not be decrypted.",
      );
    }

    const config = parseDecryptedConfig(plainText);

    if (shouldReEncrypt) {
      await this.reEncryptIfUnchanged(rawContents, config).catch(
        () => undefined,
      );
    }

    return config;
  }

  async set(config: OpenAiStoredConfig): Promise<void> {
    const parsed = openAiStoredConfigSchema.parse(config);
    await assertEncryptionAvailable(this.safeStorage);

    const encryptedPayload = (
      await this.safeStorage.encryptStringAsync(JSON.stringify(parsed))
    ).toString("base64");
    const document: StoredCredentialsDocument = {
      version: OPENAI_CREDENTIALS_VERSION,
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

  private async readCredentialDocument(): Promise<string | null> {
    let handle: FileHandle | null = null;
    try {
      handle = await open(
        this.credentialPath,
        constants.O_RDONLY | constants.O_NOFOLLOW,
      );
      const stats = await handle.stat();
      if (!stats.isFile()) {
        throw new OpenAiCredentialStoreError(
          "OpenAI credentials file is invalid.",
        );
      }
      if (stats.size > MAX_OPENAI_CREDENTIALS_DOCUMENT_BYTES) {
        throw new OpenAiCredentialStoreError(
          "OpenAI credentials file is invalid.",
        );
      }
      const buffer = Buffer.alloc(stats.size);
      const { bytesRead } = await handle.read(buffer, 0, stats.size, 0);
      if (bytesRead !== stats.size) {
        throw new OpenAiCredentialStoreError(
          "OpenAI credentials file is invalid.",
        );
      }
      return buffer.toString("utf8");
    } catch (error) {
      if (isEnoent(error)) {
        return null;
      }
      if (error instanceof OpenAiCredentialStoreError) {
        throw error;
      }
      throw new OpenAiCredentialStoreError(
        "OpenAI credentials file is invalid.",
      );
    } finally {
      await handle?.close().catch(() => undefined);
    }
  }

  private async reEncryptIfUnchanged(
    expectedRawContents: string,
    config: OpenAiStoredConfig,
  ): Promise<void> {
    await this.runExclusiveWrite(async () => {
      const currentRawContents = await this.readCredentialDocument();
      if (currentRawContents !== expectedRawContents) {
        return;
      }
      if (!(await this.safeStorage.isAsyncEncryptionAvailable())) {
        return;
      }
      const encryptedPayload = (
        await this.safeStorage.encryptStringAsync(JSON.stringify(config))
      ).toString("base64");
      const document: StoredCredentialsDocument = {
        version: OPENAI_CREDENTIALS_VERSION,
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
      await temporaryHandle.sync();
      await temporaryHandle.close();
      temporaryHandle = null;

      if (await fileExists(this.credentialPath)) {
        await assertSafeFinalPath(this.credentialPath);
      }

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
