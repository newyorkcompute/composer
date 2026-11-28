"use client";

import { useCallback, useLayoutEffect, useRef, type PointerEvent as ReactPointerEvent } from "react";
import { findTakeFolderForClip } from "@composer/desktop/shared/take-folders";
import type { AudioClip, MidiClip, StoreAction, Track } from "@/lib/project";

export type UseTakeFolderPointerPolicyOptions = {
  dispatch: (action: StoreAction) => void;
};

/** Take-folder pointer-down policies (active take selection) kept out of generic clip drag. */
export function useTakeFolderPointerPolicy({ dispatch }: UseTakeFolderPointerPolicyOptions) {
  const dispatchRef = useRef(dispatch);
  useLayoutEffect(() => {
    dispatchRef.current = dispatch;
  });

  const applyActiveTakeOnPointerDown = useCallback(
    (
      event: ReactPointerEvent<HTMLElement>,
      track: Track,
      clip: MidiClip | AudioClip,
    ): void => {
      const folder = findTakeFolderForClip(track.takeFolders, clip.id);
      if (
        !folder?.expanded ||
        folder.activeTakeClipId === clip.id ||
        event.button !== 0 ||
        event.shiftKey
      ) {
        return;
      }
      dispatchRef.current({
        type: "SET_TAKE_FOLDER_ACTIVE_TAKE",
        trackId: track.id,
        folderId: folder.id,
        clipId: clip.id,
      });
    },
    [],
  );

  return { applyActiveTakeOnPointerDown };
}