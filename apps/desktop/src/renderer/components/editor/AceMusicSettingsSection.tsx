"use client";

import { refreshMusicProviderSelection } from "@/hooks/music-provider-selection";
import { ApiKeySettingsSection } from "./ApiKeySettingsSection";

const api = {
  get: () => window.composer.settings.getAceMusic(),
  set: (apiKey: string) => window.composer.settings.setAceMusic(apiKey),
  remove: () => window.composer.settings.removeAceMusic(),
  test: () => window.composer.settings.testAceMusic(),
};

export function AceMusicSettingsSection() {
  return (
    <ApiKeySettingsSection
      id="ace-music"
      title="ACE Music"
      serviceName="ACE Music"
      description="For whole songs from ACE Music. Needs prepaid API credit, which is separate from a subscription on its website."
      note="The connection test looks up your latest song and does not make music."
      api={api}
      onKeyChange={() => void refreshMusicProviderSelection()}
    />
  );
}
