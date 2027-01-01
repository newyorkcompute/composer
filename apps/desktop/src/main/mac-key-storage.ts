import { spawn } from "node:child_process";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

import type { SafeStorageAdapter } from "./api-key-credential-store";

/** Runs macOS's `security` tool with commands on its input, where other programs can't see them. */
export type RunSecurity = (
  args: string[],
  input?: string,
) => Promise<{ exitCode: number | null; output: string }>;

/** Starts what this class encrypted. Electron's own encryption starts with "v10" or "v11". */
const FORMAT = Buffer.from("composer1:");
const CIPHER = "aes-256-gcm";
const IV_BYTES = 12;
const TAG_BYTES = 16;
const NOT_FOUND = 44;

/**
 * Encrypts API keys on a Mac with a random key in the login keychain, like Electron's
 * `safeStorage`. That one ties its key to the exact build of the app unless Apple issued the app's
 * certificate, so macOS would ask for the login password after every update. Here macOS's own tool
 * reads the key, as in GitHub's `gh`. With an Apple certificate, `safeStorage` is the better choice:
 * it also keeps other programs of the same user from reading the key.
 */
export class MacKeyStorage implements SafeStorageAdapter {
  private key: Promise<Buffer> | null = null;

  constructor(
    private readonly appName: string,
    /** Reads what earlier versions of Composer saved. */
    private readonly electronStorage: SafeStorageAdapter,
    private readonly runSecurity: RunSecurity = runSecurityTool,
  ) {}

  async isAsyncEncryptionAvailable(): Promise<boolean> {
    try {
      await this.getKey();
      return true;
    } catch (error) {
      console.error("The keychain is not available:", error);
      return false;
    }
  }

  async encryptStringAsync(plainText: string): Promise<Buffer> {
    const iv = randomBytes(IV_BYTES);
    const cipher = createCipheriv(CIPHER, await this.getKey(), iv, { authTagLength: TAG_BYTES });
    const encrypted = Buffer.concat([cipher.update(plainText, "utf8"), cipher.final()]);
    return Buffer.concat([FORMAT, iv, cipher.getAuthTag(), encrypted]);
  }

  async decryptStringAsync(encrypted: Buffer): Promise<{ result: string; shouldReEncrypt: boolean }> {
    if (!encrypted.subarray(0, FORMAT.length).equals(FORMAT)) {
      const { result } = await this.electronStorage.decryptStringAsync(encrypted);
      return { result, shouldReEncrypt: true };
    }
    const tagStart = FORMAT.length + IV_BYTES;
    const textStart = tagStart + TAG_BYTES;
    const iv = encrypted.subarray(FORMAT.length, tagStart);
    const decipher = createDecipheriv(CIPHER, await this.getKey(), iv, { authTagLength: TAG_BYTES });
    decipher.setAuthTag(encrypted.subarray(tagStart, textStart));
    const result = Buffer.concat([decipher.update(encrypted.subarray(textStart)), decipher.final()]);
    return { result: result.toString("utf8"), shouldReEncrypt: false };
  }

  private getKey(): Promise<Buffer> {
    this.key ??= this.readOrMakeKey().catch((error: unknown) => {
      // The keychain can be locked for now.
      this.key = null;
      throw error;
    });
    return this.key;
  }

  private async readOrMakeKey(): Promise<Buffer> {
    const existing = await this.readKey();
    if (existing) return existing;
    const { service, account } = this.names();
    const key = randomBytes(32).toString("hex");
    await this.runSecurity(["-i"], `add-generic-password -s "${service}" -a "${account}" -w ${key}\n`);
    // With -i the tool doesn't report a failure.
    const saved = await this.readKey();
    if (!saved) throw new Error("The keychain did not keep Composer’s key.");
    return saved;
  }

  private async readKey(): Promise<Buffer | null> {
    const { service, account } = this.names();
    const { exitCode, output } = await this.runSecurity([
      "find-generic-password",
      "-s",
      service,
      "-a",
      account,
      "-w",
    ]);
    if (exitCode === NOT_FOUND) return null;
    const key = output.trim();
    // Never replaced: what it encrypted would be lost.
    if (exitCode !== 0 || !/^[0-9a-f]{64}$/.test(key)) {
      throw new Error(`Composer’s key could not be read from the keychain (${exitCode}).`);
    }
    return Buffer.from(key, "hex");
  }

  private names() {
    return { service: `${this.appName} API Keys`, account: this.appName };
  }
}

/** Stands in for the `security` tool and the login keychain in tests. It forgets its key when the app ends. */
export function memoryKeychain(): RunSecurity {
  let key: string | undefined;
  return async (args, input) => {
    if (args[0] === "-i") {
      key = input?.match(/-w (\S+)\n$/)?.[1];
      return { exitCode: 0, output: "" };
    }
    return key ? { exitCode: 0, output: `${key}\n` } : { exitCode: NOT_FOUND, output: "" };
  };
}

const runSecurityTool: RunSecurity = (args, input = "") =>
  new Promise((resolve, reject) => {
    const tool = spawn("/usr/bin/security", args, { stdio: ["pipe", "pipe", "ignore"] });
    let output = "";
    tool.stdout.setEncoding("utf8").on("data", (text: string) => {
      output += text;
    });
    tool.on("error", reject);
    tool.on("close", (exitCode) => resolve({ exitCode, output }));
    tool.stdin.on("error", () => undefined); // It can end before it reads its input.
    tool.stdin.end(input);
  });
