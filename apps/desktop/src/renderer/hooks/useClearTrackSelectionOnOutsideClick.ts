"use client";

import { useEffect, useRef, useLayoutEffect } from "react";
import {
  isPointerInsideSelectedTracks,
  isPointerInsideSelectionSafeChrome,
  selectionAfterClearingTrackSelection,
} from "@/lib/editor/track-selection-outside-click";
import { useProjectStore } from "./useProjectStore";

export function useClearTrackSelectionOnOutsideClick(): void {
  const { project, dispatch } = useProjectStore();
  const projectRef = useRef(project);
  useLayoutEffect(() => {
    projectRef.current = project;
  });

  useEffect(() => {
    const handlePointerDown = (event: PointerEvent) => {
      const { selection } = projectRef.current;
      if (isPointerInsideSelectionSafeChrome(event.target)) {
        return;
      }
      if (isPointerInsideSelectedTracks(event.target, selection.trackIds)) {
        return;
      }

      const nextSelection = selectionAfterClearingTrackSelection(selection);
      if (!nextSelection) return;

      dispatch({
        type: "SET_SELECTION",
        selection: nextSelection,
      });
    };

    window.addEventListener("pointerdown", handlePointerDown);
    return () => window.removeEventListener("pointerdown", handlePointerDown);
  }, [dispatch]);
}
