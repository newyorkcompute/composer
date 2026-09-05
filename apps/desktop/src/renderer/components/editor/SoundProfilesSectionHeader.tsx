"use client";

import { Loader2, Music2, RefreshCw } from "lucide-react";

import { Button } from "@/components/ui/button";
import type { SoundProfilesLoadState } from "./sound-profiles-ui";

export function SoundProfilesSectionHeader({
  enabled,
  loadState,
  onRefresh,
}: {
  enabled: boolean;
  loadState: SoundProfilesLoadState;
  onRefresh: () => void;
}) {
  return (
    <div className="flex items-start gap-3">
      <div className="mt-0.5 rounded-md border border-border bg-(--surface-control) p-2 text-muted-foreground">
        <Music2 size={16} aria-hidden />
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <h2
            id="sound-profiles-settings-title"
            className="text-sm font-medium"
          >
            Sound Profiles
          </h2>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onRefresh}
            disabled={!enabled || loadState !== "idle"}
            aria-label="Refresh sound profiles"
          >
            {loadState === "loading" ? (
              <Loader2 className="animate-spin" />
            ) : (
              <RefreshCw size={14} />
            )}
            Refresh
          </Button>
        </div>
        <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
          Train or choose ElevenLabs sound profiles to bias music generation.
          Selection applies automatically to prompt, plan, detailed stream,
          inpaint, and reference conditioning requests.
        </p>
      </div>
    </div>
  );
}
