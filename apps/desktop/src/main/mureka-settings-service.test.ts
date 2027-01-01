import { expect, it, vi } from "vitest";

import { MurekaSettingsService } from "./mureka-settings-service";
import { ApiKeyCredentialStore } from "./api-key-credential-store";
import { tempDirMaker } from "../test/temp-dirs";

const makeTempDir = tempDirMaker();

it("checks a Mureka key by looking up the balance, without making a song", async () => {
  const store = new ApiKeyCredentialStore(
    await makeTempDir(),
    {
      isAsyncEncryptionAvailable: async () => true,
      encryptStringAsync: async (value) => Buffer.from(value),
      decryptStringAsync: async (value) => ({ result: value.toString(), shouldReEncrypt: false }),
    },
    "mureka-credentials.json",
    "Mureka",
  );
  const fetch = vi.fn(async (_url: string | URL | Request, _init?: RequestInit) => Response.json({}));
  const service = new MurekaSettingsService(store, {
    env: { MUREKA_API_KEY: "env-key" },
    fetch,
  });

  await expect(service.testConnection()).resolves.toEqual({ ok: true });
  const [url, init] = fetch.mock.calls[0]!;
  expect(String(url)).toBe("https://api.mureka.ai/v1/account/billing");
  expect(init?.method ?? "GET").toBe("GET");
  expect(new Headers(init?.headers).get("Authorization")).toBe("Bearer env-key");
});
