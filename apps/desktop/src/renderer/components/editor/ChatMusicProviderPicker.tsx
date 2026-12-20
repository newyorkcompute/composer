"use client";

import { Button } from "@/components/ui/button";
import { SelectField } from "@/components/ui/select-field";
import { isMusicProviderId } from "@/hooks/music-provider-selection";
import { useMusicProviderSelection } from "@/hooks/useMusicProviderSelection";
import type { MusicProviderId } from "../../../shared/music-provider";

interface ChatMusicProviderPickerProps {
  onOpenSettings?: () => void;
}

function isActiveProviderConfigured(
  activeProviderId: MusicProviderId,
  elevenLabsConfigured: boolean,
  lyriaConfigured: boolean,
): boolean {
  if (activeProviderId === "lyria") {
    return lyriaConfigured;
  }
  return elevenLabsConfigured;
}

function unconfiguredHint(
  activeProviderId: MusicProviderId,
): string {
  if (activeProviderId === "lyria") {
    return "Add a Gemini API key in Settings to generate music with Lyria.";
  }
  return "Add an ElevenLabs API key in Settings to generate music.";
}

export function ChatMusicProviderPicker({
  onOpenSettings,
}: ChatMusicProviderPickerProps) {
  const {
    activeProviderId,
    elevenLabsConfigured,
    lyriaConfigured,
    isBusy,
    error,
    hasLoaded,
    settingsAvailable,
    selectProvider,
  } = useMusicProviderSelection();

  const configured = isActiveProviderConfigured(
    activeProviderId,
    elevenLabsConfigured,
    lyriaConfigured,
  );
  const showUnconfiguredHint =
    hasLoaded && settingsAvailable && !configured && error == null;

  return (
    <div className="editor-composer-music-provider">
      <div className="editor-composer-music-provider-row">
        <span className="editor-composer-music-provider-label">Music</span>
        <SelectField
          size="sm"
          value={activeProviderId}
          disabled={isBusy}
          aria-label="Music provider"
          onValueChange={(value) => {
            if (!isMusicProviderId(value)) return;
            void selectProvider(value);
          }}
        >
          <option value="elevenlabs">ElevenLabs</option>
          <option value="lyria">Lyria</option>
        </SelectField>
      </div>
      {showUnconfiguredHint && (
        <div className="editor-composer-music-provider-hint">
          <span>{unconfiguredHint(activeProviderId)}</span>
          {onOpenSettings ? (
            <Button
              type="button"
              size="xs"
              variant="secondary"
              onClick={onOpenSettings}
            >
              Open Settings
            </Button>
          ) : null}
        </div>
      )}
      {error ? (
        <p className="editor-composer-music-provider-error" role="status">
          {error}
        </p>
      ) : null}
    </div>
  );
}