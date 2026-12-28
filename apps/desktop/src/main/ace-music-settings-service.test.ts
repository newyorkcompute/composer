import { expect, it, vi } from "vitest";

import { AceMusicSettingsService } from "./ace-music-settings-service";
import { ApiKeyCredentialStore } from "./api-key-credential-store";
import { tempDirMaker } from "../test/temp-dirs";

const makeTempDir = tempDirMaker();

it("checks an ACE Music key by looking up a song, without making one", async () => {
  const store = new ApiKeyCredentialStore(
    await makeTempDir(),
    {
      isAsyncEncryptionAvailable: async () => true,
      encryptStringAsync: async (value) => Buffer.from(value),
      decryptStringAsync: async (value) => ({ result: value.toString(), shouldReEncrypt: false }),
    },
    "ace-music-credentials.json",
    "ACE Music",
  );
  const fetch = vi.fn(async (_url: string | URL | Request, _init?: RequestInit) => Response.json({}));
  const service = new AceMusicSettingsService(store, {
    env: { ACE_MUSIC_API_KEY: "env-key" },
    fetch,
  });

  await expect(service.testConnection()).resolves.toEqual({ ok: true });
  const [url, init] = fetch.mock.calls[0]!;
  expect(String(url)).toBe("https://api.acemusic.ai/v1/tasks?limit=1");
  expect(init?.method ?? "GET").toBe("GET");
  expect(new Headers(init?.headers).get("Authorization")).toBe("Bearer env-key");
});
