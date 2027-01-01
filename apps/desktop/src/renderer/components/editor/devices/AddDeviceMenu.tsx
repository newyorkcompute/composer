"use client";

import { useSyncExternalStore, type ReactNode } from "react";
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
import { getMyPlugins, subscribeMyPlugins } from "@/lib/editor/my-plugins";
import type { DeviceChannel } from "@composer/song";
import { createRecipeInsert } from "@composer/song/recipe-knobs";
import type { Recipe } from "@composer/song/recipes";
import {
  createPluginInsert,
  createTrackInsert,
  MAX_TRACK_INSERTS,
  TRACK_INSERT_LABELS,
  TRACK_INSERT_TYPES,
} from "@composer/song/track-inserts";
import type { InsertEditing } from "./useInsertEditing";

/** Effects from elsewhere, in a menu of their own. */
function MoreEffects<Item extends { name: string }>({
  label,
  items,
  onAdd,
}: {
  label: string;
  items: readonly Item[];
  onAdd: (item: Item) => void;
}) {
  if (items.length === 0) return null;
  return (
    <MenuSub>
      <MenuSubTrigger>
        <span>{label}</span>
        <ChevronRight className="editor-track-menu-chevron" aria-hidden />
      </MenuSubTrigger>
      <TrackMenuSubContent aria-label={label}>
        {items.map((item) => (
          <MenuItem key={item.name} compact onClick={() => onAdd(item)}>
            {item.name}
          </MenuItem>
        ))}
      </TrackMenuSubContent>
    </MenuSub>
  );
}

/** The effects that someone described and kept, and those that are installed on this computer. */
function OwnEffects({ onAdd, onAddPlugin }: { onAdd: (recipe: Recipe) => void; onAddPlugin: (name: string) => void }) {
  const saved = useSyncExternalStore(subscribeMyPlugins, getMyPlugins);
  const installed = useEffectPlugins().map((name) => ({ name }));
  if (saved.length + installed.length === 0) return null;
  return (
    <>
      <MenuSeparator />
      <MoreEffects label="My plugins" items={saved} onAdd={onAdd} />
      <MoreEffects label="Plugins" items={installed} onAdd={({ name }) => onAddPlugin(name)} />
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
        <OwnEffects
          onAdd={(recipe) => editing.commit([...editing.inserts, createRecipeInsert(recipe)])}
          onAddPlugin={addPlugin}
        />
      </MenuContent>
    </Menu>
  );
}
