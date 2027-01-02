import { describe, expect, it, vi } from "vitest";

import type { MusicProviderId } from "@composer/ai-music/music-provider";
import { MusicProviderRegistry } from "./music-provider-registry";

const elevenLabsSong = vi.fn();

type Key = boolean | "unreadable";

function createRegistry(
  keys: Partial<Record<MusicProviderId, Key>>,
  chosen?: MusicProviderId,
  credits: boolean | "with ElevenLabs" = false,
) {
  const settings = (providerId: MusicProviderId) =>
    ({
      getStatus: async () => {
        if (keys[providerId] === "unreadable") {
          throw new Error("could not be decrypted");
        }
        return { configured: keys[providerId] ?? false };
      },
      resolveApiKey: async () => {
        if (keys[providerId] !== true) throw new Error("no key");
        return "key";
      },
    }) as never;
  return new MusicProviderRegistry({
    elevenLabsSettings: settings("elevenlabs"),
    geminiSettings: settings("lyria"),
    aceMusicSettings: settings("acemusic"),
    murekaSettings: settings("mureka"),
    codex: { ...(settings("codex") as object), sound: {} } as never,
    finetuneSelection: { resolveForGeneration: vi.fn() } as never,
    credits: {
      activeClient: async () => (credits ? ({} as never) : null),
      elevenLabsClient: async () => (credits === "with ElevenLabs" ? ({ elevenLabsSong } as never) : null),
    },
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
    [{ mureka: true, codex: true }, "mureka"],
    [{ codex: true }, "codex"],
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

  describe("while credits pay for ElevenLabs too", () => {
    const song = {
      requestId: crypto.randomUUID(),
      prompt: "Warm jazz",
      musicLengthMs: 60_000,
      projectGeneration: 1,
    };
    const session = { signal: new AbortController().signal };

    it("keeps Lyria until someone picks ElevenLabs, which then only writes new songs", async () => {
      const registry = createRegistry({}, undefined, "with ElevenLabs");
      expect(await registry.getStatus()).toEqual({
        activeProviderId: "lyria",
        configuredProviderIds: ["lyria", "elevenlabs"],
        newSongsOnlyIds: ["elevenlabs"],
      });
      await registry.select("elevenlabs");
      const { projectGeneration: _, ...sent } = song;
      await (await registry.getFor("promptGenerate")).generate(song, session);
      expect(elevenLabsSong).toHaveBeenCalledExactlyOnceWith(sent, session.signal);
      expect((await registry.getFor("inpaint", "elevenlabs")).id).toBe("lyria");
      const stems = (await registry.getFor("stemSeparation")).separateStems({} as never, session);
      await expect(stems).rejects.toThrow("Add one under Settings → API keys.");
    });

    it("uses someone's own key for everything", async () => {
      const registry = createRegistry({ elevenlabs: true }, "elevenlabs", "with ElevenLabs");
      expect(await registry.getStatus()).not.toHaveProperty("newSongsOnlyIds");
      expect((await registry.getFor("inpaint")).id).toBe("elevenlabs");
    });

    it("goes back to Lyria when our server stops offering it", async () => {
      const registry = createRegistry({}, "elevenlabs", true);
      expect((await registry.getStatus()).activeProviderId).toBe("lyria");
      expect((await registry.getFor("promptGenerate")).id).toBe("lyria");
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
    ["addLayer", "lyria"],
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
