"use client";

import { useEffect } from "react";
import {
  domElementToSpaceTransportNode,
  shouldHandleSpaceTransportKey,
} from "@/lib/editor/space-transport-shortcut";
import { usePlayback } from "./usePlayback";

export function useSpaceTransportShortcut(): void {
  const { isPlaying, play, stop } = usePlayback();

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        !shouldHandleSpaceTransportKey({
          key: event.key,
          repeat: event.repeat,
          target: domElementToSpaceTransportNode(
            event.target instanceof Element ? event.target : null,
          ),
        })
      ) {
        return;
      }

      event.preventDefault();
      if (isPlaying) stop();
      else play();
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isPlaying, play, stop]);
}
