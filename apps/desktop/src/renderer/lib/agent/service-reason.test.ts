import { describe, expect, it } from "vitest";

import { addPartsHint, serviceReason } from "./service-reason";

const all = ["lyria", "elevenlabs", "acemusic", "mureka"] as const;
const picked = (activeProviderId: (typeof all)[number]) =>
  ({ activeProviderId, configuredProviderIds: all }) as const;

describe("serviceReason", () => {
  it("says what the picked service can't do", () => {
    expect(serviceReason("addLayer", picked("acemusic"))).toBe("ACE Music can’t add parts to a song");
    expect(serviceReason("extendAudioClip", picked("mureka"))).toBe("Mureka can’t extend a song");
  });

  it("says nothing when the picked service does the job, or none can", () => {
    expect(serviceReason("addLayer", picked("lyria"))).toBeNull();
    expect(serviceReason("generateAudio", picked("mureka"))).toBeNull();
    const onlyMureka = { activeProviderId: "mureka", configuredProviderIds: ["mureka"] } as const;
    expect(serviceReason("addLayer", onlyMureka)).toBeNull();
  });

  it("blames credits only for what a key would allow", () => {
    const onCredits = { ...picked("elevenlabs"), newSongsOnlyIds: ["elevenlabs"] } as const;
    expect(serviceReason("inpaintAudioSelection", onCredits)).toBe(
      "ElevenLabs can’t change part of a song on credits",
    );
    expect(serviceReason("addLayer", onCredits)).toBe("ElevenLabs can’t add parts to a song");
  });

  it("explains a clip that goes back to the service that made it", () => {
    const run = (madeWith: string) =>
      serviceReason("inpaintAudioSelection", picked("elevenlabs"), madeWith);
    expect(run("Google Lyria · about $0.10")).toBe("it made the original clip");
    expect(run("ElevenLabs")).toBeNull();
  });

  it("explains a part that the picked service could not write", () => {
    expect(serviceReason("addLayer", picked("lyria"), "Mureka · about $0.09")).toBe("Google Lyria was blocked");
    expect(serviceReason("addLayer", picked("mureka"), "Google Lyria · about $0.20")).toBe(
      "Mureka can’t write this kind of part",
    );
    expect(serviceReason("addLayer", picked("mureka"), "Mureka · about $0.09")).toBeNull();
  });
});

describe("addPartsHint", () => {
  it("names the service that adds parts instead, if there is one", () => {
    expect(addPartsHint(picked("lyria"))).toBeNull();
    expect(addPartsHint(picked("mureka"))).toBeNull();
    expect(addPartsHint(picked("acemusic"))).toBe("Can’t add parts to a song, so Google Lyria does");
    expect(addPartsHint({ activeProviderId: "acemusic", configuredProviderIds: ["acemusic"] })).toBe(
      "Can’t add parts to a song",
    );
  });
});
