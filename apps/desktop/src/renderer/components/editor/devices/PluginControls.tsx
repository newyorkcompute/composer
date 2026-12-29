"use client";

import { AppWindow } from "lucide-react";
import { Button } from "@composer/ui/components/button";
import { useEffectPlugins } from "@/hooks/useTrackPlugins";
import { openPlugin } from "@/lib/audio/audio-engine";
import type { PluginInsert } from "@composer/song/track-inserts";

/** A plugin has its settings in a window of its own. */
export function PluginControls({
  channelId,
  insert,
  disabled,
}: {
  channelId: string;
  insert: PluginInsert;
  disabled: boolean;
}) {
  const isAvailable = useEffectPlugins().includes(insert.name);
  return (
    <div className="editor-device-body">
      {isAvailable ? (
        <Button
          type="button"
          variant="secondary"
          size="sm"
          className="m-auto"
          disabled={disabled}
          onClick={() => openPlugin({ channelId, insertId: insert.id })}
          aria-label={`Open ${insert.name}`}
        >
          <AppWindow size={14} aria-hidden />
          Open
        </Button>
      ) : (
        <p className="m-auto text-center text-xs text-muted-foreground">
          Not available, so the sound skips it. Its settings are kept.
        </p>
      )}
    </div>
  );
}
