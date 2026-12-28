"use client";

import { SelectField } from "@composer/ui/components/select-field";
import { MUSIC_MODELS, MUSIC_PROVIDER_IDS } from "@composer/ai-music/music-provider";
import { isMusicProviderId } from "@/hooks/music-provider-selection";
import { useMusicProviderSelection } from "@/hooks/useMusicProviderSelection";
import { SettingsError, SettingsRow } from "./SettingsParts";

export function MusicProviderSettingsSection() {
  const { activeProviderId, isBusy, error, selectProvider } =
    useMusicProviderSelection();

  return (
    <SettingsRow
      titleId="music-provider-settings-title"
      title="Music provider"
      description="Generates and edits audio. When it can’t do something, Composer uses another one that has a key."
      control={
        <SelectField
          value={activeProviderId}
          aria-labelledby="music-provider-settings-title"
          disabled={isBusy}
          onValueChange={(next) => {
            if (isMusicProviderId(next)) void selectProvider(next);
          }}
        >
          {MUSIC_PROVIDER_IDS.map((id) => (
            <option key={id} value={id}>
              {MUSIC_MODELS[id].name}
            </option>
          ))}
        </SelectField>
      }
    >
      {error && <SettingsError>{error}</SettingsError>}
    </SettingsRow>
  );
}
