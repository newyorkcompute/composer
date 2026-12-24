"use client";

import { useCallback, useMemo, useState } from "react";
import { useActiveEditingSurface } from "@/hooks/useActiveEditingSurface";
import {
  resolveDetailTrack,
  resolveMixChannel,
  type DetailView,
} from "@/lib/editor/detail-track";
import { createSelectChannelSelection } from "@/lib/editor/track-list";
import type { Project, StoreAction } from "@composer/song";

/** What the bottom panel shows, and whether it is open. */
export function useDetailPanel(project: Project, dispatch: (action: StoreAction) => void) {
  const [collapsed, setCollapsed] = useState(true);
  const [view, setView] = useState<DetailView>("clip");
  const track = useMemo(() => resolveDetailTrack(project), [project]);
  const mixChannel = useMemo(() => resolveMixChannel(project), [project]);
  const activeEditingSurface = useActiveEditingSurface();
  const showsNotes = !mixChannel && view === "clip" && track?.kind !== "audio";

  const open = useCallback((next: DetailView) => {
    setView(next);
    setCollapsed(false);
  }, []);
  const openClipEditor = useCallback(() => open("clip"), [open]);
  const openDevices = useCallback(() => open("devices"), [open]);
  const { barRange } = project.selection;
  /** For a group or the whole mix, which cannot be selected like a track. */
  const openChannelDevices = useCallback(
    (channelId: string) => {
      dispatch({
        type: "SET_SELECTION",
        selection: createSelectChannelSelection(channelId, barRange),
      });
      openDevices();
    },
    [barRange, dispatch, openDevices],
  );

  return {
    collapsed,
    setCollapsed,
    view,
    setView,
    track,
    mixChannel,
    /** Only the piano roll can take over from the arrangement. */
    editingSurface: showsNotes ? activeEditingSurface : "arrangement",
    openClipEditor,
    openDevices,
    openChannelDevices,
  };
}
