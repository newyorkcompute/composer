"use client";

import { refreshMusicProviderSelection } from "@/hooks/music-provider-selection";
import { ApiKeySettingsSection } from "./ApiKeySettingsSection";

const api = {
  get: () => window.composer.settings.getMureka(),
  set: (apiKey: string) => window.composer.settings.setMureka(apiKey),
  remove: () => window.composer.settings.removeMureka(),
  test: () => window.composer.settings.testMureka(),
};

export function MurekaSettingsSection() {
  return (
    <ApiKeySettingsSection
      id="mureka"
      title="Mureka"
      serviceName="Mureka"
      description="For whole songs, and parts that fit your song, from Mureka. Needs prepaid API credit, which is separate from a membership on its website."
      note="The connection test looks up your balance and does not make music."
      api={api}
      onKeyChange={() => void refreshMusicProviderSelection()}
    />
  );
}
