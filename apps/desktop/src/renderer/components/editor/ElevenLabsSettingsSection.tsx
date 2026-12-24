"use client";

import { refreshMusicProviderSelection } from "@/hooks/music-provider-selection";
import { ApiKeySettingsSection } from "./ApiKeySettingsSection";

const api = {
  get: () => window.composer.settings.getElevenLabs(),
  set: (apiKey: string) => window.composer.settings.setElevenLabs(apiKey),
  remove: () => window.composer.settings.removeElevenLabs(),
  test: () => window.composer.settings.testElevenLabs(),
};

export function ElevenLabsSettingsSection() {
  return (
    <ApiKeySettingsSection
      id="elevenlabs"
      title="ElevenLabs"
      serviceName="ElevenLabs"
      description="For ElevenLabs music and sound profiles."
      testLabel="Test with 3s generation"
      note="The connection test generates and discards three seconds of music, which uses a small amount of ElevenLabs quota."
      api={api}
      onKeyChange={() => void refreshMusicProviderSelection()}
    />
  );
}
