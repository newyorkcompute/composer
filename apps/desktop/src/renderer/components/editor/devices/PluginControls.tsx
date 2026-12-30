"use client";

import { AppWindow } from "lucide-react";
import { Button } from "@composer/ui/components/button";
import { useEffectPlugins, useHasSidechain } from "@/hooks/useTrackPlugins";
import { openPlugin } from "@/lib/audio/audio-engine";
import type { Track } from "@composer/song";
import type { PluginInsert } from "@composer/song/track-inserts";
import { SidechainField } from "./SidechainField";

/** A plugin has its settings in a window of its own. */
export function PluginControls({
  channelId,
  insert,
  tracks,
  disabled,
  onSidechainChange,
}: {
  channelId: string;
  insert: PluginInsert;
  /** All tracks of the song, for it to listen to. */
  tracks: readonly Track[];
  disabled: boolean;
  onSidechainChange: (trackId: string | undefined) => void;
}) {
  const hasSidechain = useHasSidechain(insert.name) || insert.sidechainTrackId !== undefined;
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
      {isAvailable && hasSidechain ? (
        <SidechainField
          channelId={channelId}
          insert={insert}
          tracks={tracks}
          disabled={disabled}
          hint="The track it listens to, also while that is muted. Turn its sidechain or audio trigger on in its own window too"
          onChange={onSidechainChange}
        />
      ) : null}
    </div>
  );
}
