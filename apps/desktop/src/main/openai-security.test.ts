import { readFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { openAiSetInputSchema } from "../shared/openai-settings";
import {
  OPENAI_CREDENTIALS_FILENAME,
  OpenAiCredentialStore,
  type SafeStorageAdapter,
} from "./openai-credential-store";
import {
  OpenAiSettingsService,
  redactSensitiveText,
} from "./openai-settings-service";
import { tempDirMaker } from "../test/temp-dirs";

const makeTempDir = tempDirMaker();

function createSafeStorage(): SafeStorageAdapter {
  return {
    isAsyncEncryptionAvailable: async () => true,
    encryptStringAsync: async (plainText: string) =>
      Buffer.from(`enc:${plainText}`, "utf8"),
    decryptStringAsync: async (encrypted: Buffer) => {
      const text = encrypted.toString("utf8");
      return { result: text.slice(4), shouldReEncrypt: false };
    },
  };
}

describe("OpenAI security boundaries", () => {
  it("never exposes API keys in status, credential files, or redacted errors", async () => {
    const directory = await makeTempDir();
    const secret = "sk-packaged-secret-key";
    const store = new OpenAiCredentialStore(directory, createSafeStorage());
    const service = new OpenAiSettingsService(store);

    await service.setConfig({ apiKey: secret, model: "gpt-5.4-mini" });
    const status = await service.getStatus();
    const statusJson = JSON.stringify(status);
    const credentialFile = await readFile(
      path.join(directory, OPENAI_CREDENTIALS_FILENAME),
      "utf8",
    );

    expect(statusJson).not.toContain(secret);
    expect(credentialFile).not.toContain(secret);
    expect(
      redactSensitiveText(
        `Authorization Bearer ${secret} failed for https://api.openai.com/v1`,
        secret,
        "https://api.openai.com/v1",
      ),
    ).not.toContain(secret);
  });

  it("rejects hostile base URLs at the shared schema boundary", () => {
    expect(
      openAiSetInputSchema.safeParse({
        apiKey: "sk-test",
        baseURL: "http://proxy.evil.example/v1",
      }).success,
    ).toBe(false);
    expect(
      openAiSetInputSchema.safeParse({
        apiKey: "sk-test",
        baseURL: "https://api.openai.com/v1?token=leak",
      }).success,
    ).toBe(false);
    expect(
      openAiSetInputSchema.safeParse({
        apiKey: "sk-test",
        baseURL: "https://169.254.169.254/latest/meta-data",
      }).success,
    ).toBe(false);
  });
});
