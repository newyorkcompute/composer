import { describe, expect, it } from "vitest";

import {
  madeWith,
  maxPromptMusicMs,
  missingMusicProviderMessage,
  musicProviderFor,
  musicRate,
} from "./music-provider";

describe("what the user sees about a paid job", () => {
  it.each([
    ["lyria", { lengthMs: 180_000 }, "Google Lyria · about $0.10"],
    ["lyria", { requests: 2, inCredits: true }, "Google Lyria · 20 credits"],
    ["lyria", { requests: 2 }, "Google Lyria · about $0.20"],
    ["elevenlabs", { lengthMs: 180_000 }, "ElevenLabs · about $0.45"],
    ["elevenlabs", { lengthMs: 180_000, inCredits: true }, "ElevenLabs · 45 credits"],
    ["elevenlabs", { lengthMs: 61_000, inCredits: true }, "ElevenLabs · 15.3 credits"],
    ["elevenlabs", undefined, "ElevenLabs"],
    ["acemusic", { lengthMs: 180_000 }, "ACE Music · about $0.15"],
    ["mureka", { lengthMs: 180_000 }, "Mureka · about $0.15"],
    ["mureka", { isPart: true }, "Mureka · about $0.09"],
  ] as const)("%s, %o", (providerId, job, text) => {
    expect(madeWith(providerId, job)).toBe(text);
  });
});

describe("which service does a job", () => {
  const both = ["elevenlabs", "lyria"] as const;

  it("prefers the active one, and falls back to another that can do it", () => {
    const status = { activeProviderId: "lyria", configuredProviderIds: both } as const;
    expect(musicProviderFor(status, "addLayer")).toBe("lyria");
    expect(musicProviderFor(status, "stemSeparation")).toBe("elevenlabs");
  });

  it("leaves all but new songs to others where credits pay for ElevenLabs", () => {
    const status = {
      activeProviderId: "elevenlabs",
      configuredProviderIds: both,
      newSongsOnlyIds: ["elevenlabs"],
    } as const;
    expect(musicProviderFor(status, "promptGenerate")).toBe("elevenlabs");
    expect(musicProviderFor(status, "inpaint")).toBe("lyria");
    expect(musicProviderFor(status, "compositionPlan")).toBeNull();
    expect(maxPromptMusicMs(status)).toBe(300_000);
    expect(maxPromptMusicMs({ ...status, newSongsOnlyIds: undefined })).toBe(600_000);
  });

  it("finds none when no key covers the job, and says whose key is missing", () => {
    const status = { activeProviderId: "lyria", configuredProviderIds: ["lyria"] } as const;
    expect(musicProviderFor(status, "stemSeparation")).toBeNull();
    expect(missingMusicProviderMessage("stemSeparation")).toMatch(/^Only ElevenLabs can do this/);
  });
});

describe("what new music costs", () => {
  it.each([
    ["lyria", true, "10 credits a song"],
    ["lyria", false, "$0.10 a song"],
    ["elevenlabs", true, "15 credits a minute"],
    ["elevenlabs", false, "$0.15 a minute"],
    ["mureka", false, "$0.15 a song"],
  ] as const)("%s, on credits: %s", (providerId, inCredits, rate) => {
    expect(musicRate(providerId, { inCredits })).toBe(rate);
  });
});
