import { describe, expect, it, vi } from "vitest";

import type { MusicProviderId } from "@composer/desktop/shared/music-provider";
import { MusicProviderRegistry } from "./music-provider-registry";

type Key = boolean | "unreadable";

function createRegistry(
  keys: Record<MusicProviderId, Key>,
  chosen?: MusicProviderId,
) {
  const settings = (providerId: MusicProviderId) =>
    ({
      getStatus: async () => {
        if (keys[providerId] === "unreadable") {
          throw new Error("could not be decrypted");
        }
        return { configured: keys[providerId] };
      },
      resolveApiKey: vi.fn(),
    }) as never;
  return new MusicProviderRegistry({
    elevenLabsSettings: settings("elevenlabs"),
    geminiSettings: settings("lyria"),
    finetuneSelection: { resolveForGeneration: vi.fn() } as never,
    selection: {
      get: async () => chosen,
      set: async (next) => {
        chosen = next;
      },
    },
  });
}

describe("which provider makes music", () => {
  it.each([
    [{ elevenlabs: false, lyria: true }, "lyria"],
    [{ elevenlabs: true, lyria: false }, "elevenlabs"],
    [{ elevenlabs: true, lyria: true }, "lyria"],
    [{ elevenlabs: false, lyria: false }, "elevenlabs"],
    [{ elevenlabs: "unreadable", lyria: true }, "lyria"],
    [{ elevenlabs: true, lyria: "unreadable" }, "elevenlabs"],
  ] as const)("with keys %o and no choice, it is %s", async (keys, providerId) => {
    const registry = createRegistry(keys);
    expect(await registry.getActiveProviderId()).toBe(providerId);
    expect((await registry.getActive()).id).toBe(providerId);
  });

  it("uses a key saved while the app is open", async () => {
    const keys = { elevenlabs: false, lyria: false };
    const registry = createRegistry(keys);
    expect((await registry.getActive()).id).toBe("elevenlabs");
    keys.lyria = true;
    expect((await registry.getActive()).id).toBe("lyria");
  });

  it("keeps the user's choice, whichever keys are saved", async () => {
    const keys = { elevenlabs: true, lyria: false };
    const registry = createRegistry(keys);
    await registry.select("elevenlabs");
    keys.lyria = true;
    keys.elevenlabs = false;
    expect((await registry.getActive()).id).toBe("elevenlabs");
  });
});
