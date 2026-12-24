import { describe, expect, it } from "vitest";

import {
  ELEVENLABS_MUSIC_PROVIDER_CAPABILITIES,
  LYRIA_MUSIC_PROVIDER_CAPABILITIES,
  madeWith,
  musicProviderSupports,
} from "./music-provider";

describe("music-provider capabilities", () => {
  it("marks ElevenLabs as supporting plans, stems, finetunes, and streaming", () => {
    expect(
      musicProviderSupports(
        ELEVENLABS_MUSIC_PROVIDER_CAPABILITIES,
        "compositionPlan",
      ),
    ).toBe(true);
    expect(
      musicProviderSupports(ELEVENLABS_MUSIC_PROVIDER_CAPABILITIES, "finetunes"),
    ).toBe(true);
    expect(
      musicProviderSupports(
        ELEVENLABS_MUSIC_PROVIDER_CAPABILITIES,
        "progressStreaming",
      ),
    ).toBe(true);
    expect(
      musicProviderSupports(
        ELEVENLABS_MUSIC_PROVIDER_CAPABILITIES,
        "multiTurnEdit",
      ),
    ).toBe(false);
  });

  it("documents Lyria as multi-turn without plans or finetunes", () => {
    expect(
      musicProviderSupports(LYRIA_MUSIC_PROVIDER_CAPABILITIES, "multiTurnEdit"),
    ).toBe(true);
    expect(
      musicProviderSupports(
        LYRIA_MUSIC_PROVIDER_CAPABILITIES,
        "compositionPlan",
      ),
    ).toBe(false);
    expect(
      musicProviderSupports(LYRIA_MUSIC_PROVIDER_CAPABILITIES, "finetunes"),
    ).toBe(false);
    expect(LYRIA_MUSIC_PROVIDER_CAPABILITIES.duration.minMs).toBe(45_000);
  });
});

describe("what the user sees about a paid job", () => {
  it.each([
    ["lyria", { lengthMs: 180_000 }, "Google Lyria · about $0.10"],
    ["lyria", { requests: 2 }, "Google Lyria · about $0.20"],
    ["elevenlabs", { lengthMs: 180_000 }, "ElevenLabs · about $0.45"],
    ["elevenlabs", undefined, "ElevenLabs"],
  ] as const)("%s, %o", (providerId, job, text) => {
    expect(madeWith(providerId, job)).toBe(text);
  });
});
