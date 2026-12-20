import { describe, expect, it } from "vitest";

import {
  DEFAULT_MUSIC_PROVIDER_ID,
  ELEVENLABS_MUSIC_PROVIDER_CAPABILITIES,
  LYRIA_MUSIC_PROVIDER_CAPABILITIES,
  musicProviderSupports,
} from "./music-provider";

describe("music-provider capabilities", () => {
  it("defaults to elevenlabs", () => {
    expect(DEFAULT_MUSIC_PROVIDER_ID).toBe("elevenlabs");
  });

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
    expect(LYRIA_MUSIC_PROVIDER_CAPABILITIES.duration.minMs).toBe(30_000);
  });
});
