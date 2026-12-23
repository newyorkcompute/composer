"use client";

import { Button } from "@/components/ui/button";
import { useMusicProviderSelection } from "@/hooks/useMusicProviderSelection";
import type { MusicProviderId } from "../../../shared/music-provider";

export function MusicProviderSettingsSection() {
  const { activeProviderId, isBusy, error, selectProvider } =
    useMusicProviderSelection();

  const handleSelect = (providerId: MusicProviderId) => {
    void selectProvider(providerId);
  };

  return (
    <section
      className="rounded-lg border border-border bg-black/15 p-4"
      aria-labelledby="music-provider-settings-title"
    >
      <h2 id="music-provider-settings-title" className="text-sm font-medium">
        Music provider
      </h2>
      <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
        Generation, inpaint, and reference conditioning use the selected
        backend. Until you pick one, Composer uses whichever has a key.
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          variant={activeProviderId === "elevenlabs" ? "default" : "outline"}
          disabled={isBusy}
          onClick={() => handleSelect("elevenlabs")}
        >
          ElevenLabs
        </Button>
        <Button
          type="button"
          size="sm"
          variant={activeProviderId === "lyria" ? "default" : "outline"}
          disabled={isBusy}
          onClick={() => handleSelect("lyria")}
        >
          Lyria
        </Button>
      </div>
      {error && (
        <p className="mt-3 text-xs text-(--red)" role="status">
          {error}
        </p>
      )}
    </section>
  );
}