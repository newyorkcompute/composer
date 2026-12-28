import { describe, expect, it } from "vitest";

import {
  madeWith,
  missingMusicProviderMessage,
  musicProviderFor,
} from "./music-provider";

describe("what the user sees about a paid job", () => {
  it.each([
    ["lyria", { lengthMs: 180_000 }, "Google Lyria · about $0.10"],
    ["lyria", { requests: 2, inCredits: true }, "Google Lyria · 20 credits"],
    ["lyria", { requests: 2 }, "Google Lyria · about $0.20"],
    ["elevenlabs", { lengthMs: 180_000 }, "ElevenLabs · about $0.45"],
    ["elevenlabs", undefined, "ElevenLabs"],
    ["acemusic", { lengthMs: 180_000 }, "ACE Music · about $0.15"],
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

  it("finds none when no key covers the job, and says whose key is missing", () => {
    const status = { activeProviderId: "lyria", configuredProviderIds: ["lyria"] } as const;
    expect(musicProviderFor(status, "stemSeparation")).toBeNull();
    expect(missingMusicProviderMessage("stemSeparation")).toMatch(/^Only ElevenLabs can do this/);
  });
});
