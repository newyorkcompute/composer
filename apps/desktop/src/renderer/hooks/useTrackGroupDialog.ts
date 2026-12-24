"use client";

import { useState, type ComponentProps } from "react";
import type { GroupTracksDialog } from "@/components/editor/GroupTracksDialog";
import { createGroupId, type Project, type StoreAction } from "@composer/song";

/** The dialog that makes a track group, or changes the one with `groupId`. */
export function useTrackGroupDialog(
  project: Project,
  dispatch: (action: StoreAction) => void,
  onSaved: (groupId: string) => void,
) {
  const [open, setOpen] = useState(false);
  const [groupId, setGroupId] = useState<string | null>(null);

  const show = (next: string | null) => {
    setGroupId(next);
    setOpen(true);
  };

  const dialogProps: ComponentProps<typeof GroupTracksDialog> = {
    open,
    onOpenChange: setOpen,
    project,
    group: project.groups.find(({ id }) => id === groupId) ?? null,
    onSave: ({ name, trackIds }) => {
      const id = groupId ?? createGroupId();
      dispatch({ type: "SAVE_TRACK_GROUP", group: { id, name }, trackIds });
      setOpen(false);
      onSaved(id);
    },
  };

  return { newGroup: () => show(null), editGroup: show, dialogProps };
}
