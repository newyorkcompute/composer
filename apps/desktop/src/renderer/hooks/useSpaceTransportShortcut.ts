"use client";

import { useEffect, useEffectEvent } from "react";
import { isBounceActive } from "@/lib/audio/bounce-lock";
import {
  domElementToSpaceTransportNode,
  shouldHandleSpaceTransportKey,
} from "@/lib/editor/space-transport-shortcut";

const POPUPS = "[role=dialog], [role=alertdialog], [role=menu], [role=listbox]";

/** The button or clip that a click on `target` leaves focused, unless it is in a popup. */
function clickedControl(target: EventTarget | null): Element | null {
  if (!(target instanceof Element) || target.closest(POPUPS)) return null;
  return target.closest("button, [data-clip-id]");
}

/**
 * Space plays and stops the song. A button or clip reached with the keyboard keeps Space
 * for itself, but one that was just clicked does not, or Space would press it again.
 */
export function useSpaceTransportShortcut(onToggle: () => void): void {
  const toggle = useEffectEvent(onToggle);

  useEffect(() => {
    let clicked: Element | null = null;
    const onPointerDown = (event: PointerEvent) => {
      clicked = clickedControl(event.target);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Tab") clicked = null;
      if (isBounceActive()) return;
      const target = event.target instanceof Element ? event.target : null;
      if (
        !shouldHandleSpaceTransportKey({
          key: event.key,
          repeat: event.repeat,
          target: domElementToSpaceTransportNode(target === clicked ? null : target),
        })
      ) {
        return;
      }

      event.preventDefault();
      // Before a focused clip gets the key and selects only itself.
      event.stopPropagation();
      toggle();
    };

    window.addEventListener("pointerdown", onPointerDown, { capture: true });
    window.addEventListener("keydown", onKeyDown, { capture: true });
    return () => {
      window.removeEventListener("pointerdown", onPointerDown, { capture: true });
      window.removeEventListener("keydown", onKeyDown, { capture: true });
    };
  }, []);
}
