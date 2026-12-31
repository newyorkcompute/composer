"use client";

import type { ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import {
  Menu,
  MenuContent,
  MenuItem,
  MenuSeparator,
  MenuSub,
  MenuSubTrigger,
  MenuTrigger,
} from "@composer/ui/components/menu";
import { TrackMenuSubContent } from "@/components/ui/editor-overlays";
import { useEffectPlugins } from "@/hooks/useTrackPlugins";
import { openPlugin } from "@/lib/audio/audio-engine";
import { countFeature } from "@/lib/count-feature";
import type { DeviceChannel } from "@composer/song";
import {
  createPluginInsert,
  createTrackInsert,
  MAX_TRACK_INSERTS,
  TRACK_INSERT_LABELS,
  TRACK_INSERT_TYPES,
} from "@composer/song/track-inserts";
import type { InsertEditing } from "./useInsertEditing";

/** The effects that are installed on this computer. */
function PluginMenu({ onAdd }: { onAdd: (name: string) => void }) {
  const names = useEffectPlugins();
  if (names.length === 0) return null;
  return (
    <>
      <MenuSeparator />
      <MenuSub>
        <MenuSubTrigger>
          <span>Plugins</span>
          <ChevronRight className="editor-track-menu-chevron" aria-hidden />
        </MenuSubTrigger>
        <TrackMenuSubContent aria-label="Plugins">
          {names.map((name) => (
            <MenuItem key={name} compact onClick={() => onAdd(name)}>
              {name}
            </MenuItem>
          ))}
        </TrackMenuSubContent>
      </MenuSub>
    </>
  );
}

/** A button that adds a device after the ones a channel has. */
export function AddDeviceMenu({
  channel,
  editing,
  label,
  children,
}: {
  channel: DeviceChannel;
  editing: InsertEditing;
  /** For a button without words. */
  label?: string;
  children: ReactNode;
}) {
  const addPlugin = (name: string) => {
    const insert = createPluginInsert(name);
    editing.commit([...editing.inserts, insert]);
    countFeature("effect plugin");
    openPlugin({ channelId: channel.id, insertId: insert.id });
  };
  return (
    <Menu>
      <MenuTrigger
        disabled={channel.locked || channel.inserts.length >= MAX_TRACK_INSERTS}
        aria-label={label}
      >
        {children}
      </MenuTrigger>
      <MenuContent side="top" align="start">
        {TRACK_INSERT_TYPES.map((type) => (
          <MenuItem
            key={type}
            compact
            onClick={() => editing.commit([...editing.inserts, createTrackInsert(type)])}
          >
            {TRACK_INSERT_LABELS[type]}
          </MenuItem>
        ))}
        <PluginMenu onAdd={addPlugin} />
      </MenuContent>
    </Menu>
  );
}
