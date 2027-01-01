import { expect, it, vi } from "vitest";

import type { SafeStorageAdapter } from "./api-key-credential-store";
import { MacKeyStorage, memoryKeychain, type RunSecurity } from "./mac-key-storage";

const electronStorage: SafeStorageAdapter = {
  isAsyncEncryptionAvailable: async () => true,
  encryptStringAsync: async (text) => Buffer.from(`v10${text}`),
  decryptStringAsync: async (encrypted) => ({ result: encrypted.toString().slice(3) }),
};

/** Stands in for the `security` tool and the login keychain behind it. */
function fakeKeychain() {
  const keychain = { key: null as string | null, isLocked: false };
  const run: RunSecurity = async (args, input) => {
    if (keychain.isLocked) return { exitCode: 36, output: "" };
    if (args[0] === "-i") {
      keychain.key = input?.match(/-w (\S+)\n$/)?.[1] ?? null;
      return { exitCode: 0, output: "" };
    }
    return keychain.key ? { exitCode: 0, output: `${keychain.key}\n` } : { exitCode: 44, output: "" };
  };
  return Object.assign(keychain, { run: vi.fn(run) });
}

it("reads a secret again after Composer restarts", async () => {
  const keychain = memoryKeychain();
  const encrypted = await new MacKeyStorage("Composer", electronStorage, keychain).encryptStringAsync("sk-ünï");
  expect(encrypted.toString("latin1")).not.toContain("sk-");

  const restarted = new MacKeyStorage("Composer", electronStorage, keychain);
  expect(await restarted.decryptStringAsync(encrypted)).toEqual({ result: "sk-ünï", shouldReEncrypt: false });
});

it("never puts the key in the tool's arguments, which other programs can see", async () => {
  const keychain = fakeKeychain();
  await new MacKeyStorage("Composer", electronStorage, keychain.run).encryptStringAsync("sk-1");
  expect(keychain.key).toMatch(/^[0-9a-f]{64}$/);
  expect(JSON.stringify(keychain.run.mock.calls.map(([args]) => args))).not.toContain(keychain.key);
});

it("reads what earlier versions saved, and asks for it to be saved anew", async () => {
  const storage = new MacKeyStorage("Composer", electronStorage, memoryKeychain());
  expect(await storage.decryptStringAsync(Buffer.from("v10sk-old"))).toEqual({
    result: "sk-old",
    shouldReEncrypt: true,
  });
});

it("keeps the key when the keychain is locked, and works once it is open", async () => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  const keychain = fakeKeychain();
  const encrypted = await new MacKeyStorage("Composer", electronStorage, keychain.run).encryptStringAsync("sk-1");
  const { key } = keychain;

  const restarted = new MacKeyStorage("Composer", electronStorage, keychain.run);
  keychain.isLocked = true;
  expect(await restarted.isAsyncEncryptionAvailable()).toBe(false);
  keychain.isLocked = false;
  expect((await restarted.decryptStringAsync(encrypted)).result).toBe("sk-1");
  expect(keychain.key).toBe(key);
});

it("refuses a secret that someone changed", async () => {
  const storage = new MacKeyStorage("Composer", electronStorage, memoryKeychain());
  const encrypted = await storage.encryptStringAsync("sk-1");
  encrypted[encrypted.length - 1] ^= 1;
  await expect(storage.decryptStringAsync(encrypted)).rejects.toThrow();
});
