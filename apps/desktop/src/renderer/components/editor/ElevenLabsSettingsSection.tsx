"use client";

import { refreshMusicProviderSelection } from "@/hooks/music-provider-selection";
import { useMusicProviderSelection } from "@/hooks/useMusicProviderSelection";
import { ApiKeySettingsSection } from "./ApiKeySettingsSection";

const api = {
  get: () => window.composer.settings.getElevenLabs(),
  set: (apiKey: string) => window.composer.settings.setElevenLabs(apiKey),
  remove: () => window.composer.settings.removeElevenLabs(),
  test: () => window.composer.settings.testElevenLabs(),
};

export function ElevenLabsSettingsSection() {
  const isOnCredits = useMusicProviderSelection().newSongsOnlyIds.includes("elevenlabs");
  return (
    <ApiKeySettingsSection
      id="elevenlabs"
      title="ElevenLabs"
      serviceName="ElevenLabs"
      description={
        isOnCredits
          ? "Your credits pay for new ElevenLabs songs. Add a key to also change those songs, plan them by section and use sound profiles."
          : "For ElevenLabs music and sound profiles."
      }
      testLabel="Test with 3s generation"
      note="The connection test generates and discards three seconds of music, which uses a small amount of ElevenLabs quota."
      api={api}
      onKeyChange={() => void refreshMusicProviderSelection()}
    />
  );
}
