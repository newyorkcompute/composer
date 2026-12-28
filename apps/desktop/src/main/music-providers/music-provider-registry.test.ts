import { describe, expect, it, vi } from "vitest";

import type { MusicProviderId } from "@composer/ai-music/music-provider";
import { MusicProviderRegistry } from "./music-provider-registry";

type Key = boolean | "unreadable";

function createRegistry(
  keys: Partial<Record<MusicProviderId, Key>>,
  chosen?: MusicProviderId,
  credits = false,
) {
  const settings = (providerId: MusicProviderId) =>
    ({
      getStatus: async () => {
        if (keys[providerId] === "unreadable") {
          throw new Error("could not be decrypted");
        }
        return { configured: keys[providerId] ?? false };
      },
      resolveApiKey: vi.fn(),
    }) as never;
  return new MusicProviderRegistry({
    elevenLabsSettings: settings("elevenlabs"),
    geminiSettings: settings("lyria"),
    aceMusicSettings: settings("acemusic"),
    finetuneSelection: { resolveForGeneration: vi.fn() } as never,
    credits: { activeClient: async () => (credits ? ({} as never) : null) },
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
    [{ elevenlabs: true, acemusic: true }, "elevenlabs"],
  ] as const)("with keys %o and no choice, it is %s", async (keys, providerId) => {
    const registry = createRegistry(keys);
    expect((await registry.getStatus()).activeProviderId).toBe(providerId);
    expect((await registry.getFor("inpaint")).id).toBe(providerId);
  });

  it("makes music with Lyria without a key while credits pay", async () => {
    const registry = createRegistry({ elevenlabs: false, lyria: false }, undefined, true);
    expect(await registry.getStatus()).toEqual({
      activeProviderId: "lyria",
      configuredProviderIds: ["lyria"],
    });
  });

  it("uses a key saved while the app is open", async () => {
    const keys = { elevenlabs: false, lyria: false };
    const registry = createRegistry(keys);
    expect((await registry.getFor("inpaint")).id).toBe("elevenlabs");
    keys.lyria = true;
    expect((await registry.getFor("inpaint")).id).toBe("lyria");
  });

  it("keeps the user's choice, whichever keys are saved", async () => {
    const keys = { elevenlabs: true, lyria: false };
    const registry = createRegistry(keys);
    await registry.select("elevenlabs");
    keys.lyria = true;
    keys.elevenlabs = false;
    expect((await registry.getFor("inpaint")).id).toBe("elevenlabs");
  });

  it.each([
    ["lyria", "stemSeparation", "elevenlabs"],
    ["lyria", "compositionPlan", "elevenlabs"],
    ["lyria", "promptGenerate", "lyria"],
    ["elevenlabs", "addLayer", "lyria"],
    ["elevenlabs", "inpaint", "elevenlabs"],
  ] as const)("with %s chosen and both keys, %s uses %s", async (chosen, job, expected) => {
    const registry = createRegistry({ elevenlabs: true, lyria: true }, chosen);
    expect((await registry.getFor(job)).id).toBe(expected);
  });

  it.each([
    ["promptGenerate", "acemusic"],
    ["inpaint", "lyria"],
    ["referenceConditioning", "lyria"],
    ["compositionPlan", "elevenlabs"],
  ] as const)("with ACE Music chosen and every key, %s uses %s", async (job, expected) => {
    const registry = createRegistry(
      { elevenlabs: true, lyria: true, acemusic: true },
      "acemusic",
    );
    expect((await registry.getFor(job)).id).toBe(expected);
    expect((await registry.getFor(job, "acemusic")).id).toBe(expected);
  });

  it("lets the service that made a song continue it, if it has a key", async () => {
    const both = createRegistry({ elevenlabs: true, lyria: true }, "elevenlabs");
    expect((await both.getFor("inpaint", "lyria")).id).toBe("lyria");
    const one = createRegistry({ elevenlabs: true, lyria: false });
    expect((await one.getFor("inpaint", "lyria")).id).toBe("elevenlabs");
  });

  it("does not hand a job to a provider without a key", async () => {
    const registry = createRegistry({ elevenlabs: false, lyria: true });
    const provider = await registry.getFor("stemSeparation");
    expect(provider.id).toBe("lyria");
    await expect(provider.separateStems({} as never, {} as never)).rejects.toThrow(
      "Only ElevenLabs can do this, and it has no key yet.",
    );
  });
});
