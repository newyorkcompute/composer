"use client";

import { useCallback, useMemo, useState } from "react";
import { useActiveEditingSurface } from "@/hooks/useActiveEditingSurface";
import { setActiveEditingSurface } from "@/lib/editor/active-editing-surface";
import {
  resolveDetailTrack,
  resolveMixChannel,
  type DetailView,
  type DrumView,
} from "@/lib/editor/detail-track";
import type { ChosenSwing } from "@/lib/editor/drum-steps";
import { createSelectChannelSelection, createSelectTrackSelection } from "@/lib/editor/track-list";
import type { Project, StoreAction } from "@composer/song";

/** What the bottom panel shows, and whether it is open. */
export function useDetailPanel(project: Project, dispatch: (action: StoreAction) => void) {
  const [collapsed, setCollapsed] = useState(true);
  const [chosenView, setView] = useState<DetailView>("clip");
  const [drumView, setDrumView] = useState<DrumView>("steps");
  const [chosenSwing, setChosenSwing] = useState<ChosenSwing | null>(null);
  const track = useMemo(() => resolveDetailTrack(project), [project]);
  const mixChannel = useMemo(() => resolveMixChannel(project), [project]);
  /** A group and the whole mix have no clips. */
  const view = mixChannel && chosenView === "clip" ? "devices" : chosenView;
  const activeEditingSurface = useActiveEditingSurface();
  const showsNotes = view === "clip" && track?.kind !== "audio";

  const open = useCallback((next: DetailView) => {
    setView(next);
    setCollapsed(false);
  }, []);
  const openClipEditor = useCallback(() => open("clip"), [open]);
  const openDevices = useCallback(() => open("devices"), [open]);
  const toggleMixer = useCallback(() => {
    if (!collapsed && view === "mixer") setCollapsed(true);
    else {
      // The keys of the notes would otherwise still be on, such as M and S.
      setActiveEditingSurface("arrangement");
      open("mixer");
    }
  }, [collapsed, open, view]);
  const { tracks, selection } = project;
  const { barRange } = selection;
  /** A track, or a group, a shared effect or the whole mix, which are selected in another way. */
  const selectChannel = useCallback(
    (channelId: string) => {
      const select = tracks.some(({ id }) => id === channelId)
        ? createSelectTrackSelection
        : createSelectChannelSelection;
      dispatch({ type: "SET_SELECTION", selection: select(channelId, barRange) });
    },
    [barRange, dispatch, tracks],
  );
  const openChannelDevices = useCallback(
    (channelId: string) => {
      selectChannel(channelId);
      openDevices();
    },
    [openDevices, selectChannel],
  );

  return {
    collapsed,
    setCollapsed,
    view,
    setView,
    drumView,
    setDrumView,
    chosenSwing,
    setChosenSwing,
    track,
    mixChannel,
    /** Only the piano roll and the step sequencer can take over from the arrangement. */
    editingSurface: showsNotes ? activeEditingSurface : "arrangement",
    openClipEditor,
    openDevices,
    toggleMixer,
    selectChannel,
    openChannelDevices,
  };
}
