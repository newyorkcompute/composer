"use client";

import { useEffect, useMemo, useSyncExternalStore } from "react";
import type { MidiTrack, StoreAction } from "@composer/song";
import { useNoticeToast, type Notice } from "@/hooks/useNoticeToast";
import { onPluginChange, openPlugin } from "@/lib/audio/audio-engine";
import { plugins } from "@/lib/audio/plugins";
import { countFeature } from "@/lib/count-feature";

function usePlugins() {
  return useSyncExternalStore(plugins.subscribe, plugins.getSnapshot);
}

const clearNotice = () => plugins.setNotice(null);

/** Says why a plugin isn't heard. */
export function usePluginNotice() {
  const { notice } = usePlugins();
  const shown = useMemo<Notice | null>(
    () => (notice === null ? null : { kind: "error", message: notice }),
    [notice],
  );
  useNoticeToast("plugins", shown, clearNotice);
}

type Dispatch = (action: StoreAction) => void;

/** The plugins to offer for a track, with the one it has even if that can't play now. */
export function useTrackPlugins(track: MidiTrack, dispatch: Dispatch) {
  const instruments = usePlugins().available.filter(({ kind }) => kind === "instrument");
  const current = track.plugin?.name;
  const isMissing = current !== undefined && !instruments.some(({ name }) => name === current);
  return {
    options: [
      ...instruments.map(({ name }) => ({ name, label: name })),
      ...(isMissing ? [{ name: current, label: `${current} (not available)` }] : []),
    ],
    choose: (name: string) => {
      if (name !== current) {
        dispatch({ type: "SET_TRACK_PLUGIN", trackId: track.id, plugin: { name } });
        countFeature("instrument plugin");
      }
      openPlugin({ channelId: track.id });
    },
    /** Shows the window of the track's plugin. Null if it has none that can play now. */
    openCurrent: current === undefined || isMissing ? null : () => openPlugin({ channelId: track.id }),
  };
}

/** The names of the effect plugins that a channel can have now. */
export function useEffectPlugins(): string[] {
  return usePlugins().available.filter(({ kind }) => kind === "effect").map(({ name }) => name);
}

/** The ones that this computer has and that can play now. */
export function useInstalledPlugins() {
  return usePlugins().available;
}

/** Whether an effect plugin can listen to another track. */
export function useHasSidechain(name: string): boolean {
  return usePlugins().sidechained.includes(name);
}

/** Keeps what someone sets in a plugin's window in the song. */
export function usePluginChanges(dispatch: Dispatch): void {
  useEffect(
    () =>
      onPluginChange(({ channelId, insertId }, { name, state, values }) =>
        dispatch(
          insertId === undefined
            ? { type: "SET_TRACK_PLUGIN", trackId: channelId, plugin: { name, state }, values }
            : { type: "SET_INSERT_PLUGIN_STATE", channelId, insertId, state, values },
        ),
      ),
    [dispatch],
  );
}
