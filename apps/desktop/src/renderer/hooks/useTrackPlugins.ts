"use client";

import { useEffect, useSyncExternalStore } from "react";
import type { MidiTrack, StoreAction } from "@composer/song";
import { onTrackPluginChange, openTrackPlugin } from "@/lib/audio/audio-engine";
import { plugins } from "@/lib/audio/plugins";

function usePlugins() {
  return useSyncExternalStore(plugins.subscribe, plugins.getSnapshot);
}

const NOTICE_MS = 12_000;

/** Why a plugin isn't heard, for a while. */
export function usePluginNotice(): { kind: "error"; message: string } | null {
  const { notice } = usePlugins();
  useEffect(() => {
    if (!notice) return;
    const timeout = window.setTimeout(() => plugins.setNotice(null), NOTICE_MS);
    return () => window.clearTimeout(timeout);
  }, [notice]);
  return notice === null ? null : { kind: "error", message: notice };
}

type Dispatch = (action: StoreAction) => void;

/** The plugins to offer for a track, with the one it has even if that can't play now. */
export function useTrackPlugins(track: MidiTrack, dispatch: Dispatch) {
  const { available } = usePlugins();
  const current = track.plugin?.name;
  const isMissing = current !== undefined && !available.some(({ name }) => name === current);
  return {
    options: [
      ...available.map(({ name }) => ({ name, label: name })),
      ...(isMissing ? [{ name: current, label: `${current} (not available)` }] : []),
    ],
    choose: (name: string) => {
      if (name !== current) {
        dispatch({ type: "SET_TRACK_PLUGIN", trackId: track.id, plugin: { name } });
      }
      openTrackPlugin(track.id);
    },
    /** Shows the window of the track's plugin. Null if it has none that can play now. */
    openCurrent: current === undefined || isMissing ? null : () => openTrackPlugin(track.id),
  };
}

/** Keeps what someone sets in a plugin's window in the song. */
export function usePluginChanges(dispatch: Dispatch): void {
  useEffect(
    () =>
      onTrackPluginChange((trackId, plugin) =>
        dispatch({ type: "SET_TRACK_PLUGIN", trackId, plugin }),
      ),
    [dispatch],
  );
}
