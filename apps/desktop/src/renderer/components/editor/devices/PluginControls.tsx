"use client";

import { AppWindow } from "lucide-react";
import { Button } from "@composer/ui/components/button";
import { SelectField } from "@composer/ui/components/select-field";
import { useEffectPlugins, useHasSidechain } from "@/hooks/useTrackPlugins";
import { openPlugin } from "@/lib/audio/audio-engine";
import { sidechainChoices, type Track } from "@composer/song";
import type { PluginInsert } from "@composer/song/track-inserts";

const NO_TRACK = "none";

/** Which other track the plugin listens to, such as a kick drum that makes it duck. */
function SidechainField({
  channelId,
  insert,
  tracks,
  disabled,
  onChange,
}: {
  channelId: string;
  insert: PluginInsert;
  tracks: readonly Track[];
  disabled: boolean;
  onChange: (trackId: string | undefined) => void;
}) {
  const possible = sidechainChoices(tracks, channelId);
  const current = tracks.find(({ id }) => id === insert.sidechainTrackId);
  // A song that was edited elsewhere can have one that isn't possible, to take away here.
  const choices = !current || possible.includes(current) ? possible : [...possible, current];
  return (
    <div className="flex items-center gap-2 text-xs">
      <span className="text-muted-foreground">Sidechain</span>
      <SelectField
        size="sm"
        className="min-w-0 flex-1"
        value={current?.id ?? NO_TRACK}
        disabled={disabled}
        onValueChange={(value) => onChange(value === NO_TRACK ? undefined : value)}
        aria-label={`Track that ${insert.name} listens to`}
        title="The track it listens to, also while that is muted. Turn its sidechain or audio trigger on in its own window too"
      >
        <option value={NO_TRACK}>None</option>
        {choices.map(({ id, name }) => (
          <option key={id} value={id}>
            {name}
          </option>
        ))}
      </SelectField>
    </div>
  );
}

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
          onChange={onSidechainChange}
        />
      ) : null}
    </div>
  );
}
