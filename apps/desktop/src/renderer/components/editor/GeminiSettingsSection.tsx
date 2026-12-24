"use client";

import { refreshMusicProviderSelection } from "@/hooks/music-provider-selection";
import { ApiKeySettingsSection } from "./ApiKeySettingsSection";

const api = {
  get: () => window.composer.settings.getGemini(),
  set: (apiKey: string) => window.composer.settings.setGemini(apiKey),
  remove: () => window.composer.settings.removeGemini(),
  test: () => window.composer.settings.testGemini(),
};

interface GeminiSettingsSectionProps {
  onKeyChange?: () => void;
}

export function GeminiSettingsSection({
  onKeyChange,
}: GeminiSettingsSectionProps) {
  return (
    <ApiKeySettingsSection
      id="gemini"
      title="Google Gemini / Lyria"
      serviceName="Gemini"
      description="For Gemini in chat, listening to your audio and Lyria 4 music. Needs a paid Gemini API key."
      testDescription="The connection test lists Gemini models and does not generate music."
      api={api}
      onKeyChange={() => {
        // Lyria uses this key too.
        void refreshMusicProviderSelection();
        onKeyChange?.();
      }}
    />
  );
}
