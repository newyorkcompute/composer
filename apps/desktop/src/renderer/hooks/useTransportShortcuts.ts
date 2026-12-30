"use client";

import { useEffect, useEffectEvent } from "react";
import { isBounceActive } from "@/lib/audio/bounce-lock";
import {
  domElementToTransportNode,
  isTransportBlockedTarget,
  transportActionForLetter,
  transportActionForPressKey,
  type TransportAction,
} from "@/lib/editor/transport-shortcut";
import { takesLetters } from "@/lib/midi/typing-keys";

const POPUPS = "[role=dialog], [role=alertdialog], [role=menu], [role=listbox]";

/** Return renames a section and plays a sample, also one that was just clicked. */
const TAKES_RETURN = ".editor-section-chip, [role=treeitem]";

/** The button or clip that a click on `target` leaves focused, unless it is in a popup. */
function clickedControl(target: EventTarget | null): Element | null {
  if (!(target instanceof Element) || target.closest(POPUPS)) return null;
  return target.closest("button, [role=radio], [role=tab], [data-clip-id]");
}

/**
 * Keys for playback. A button or clip reached with the keyboard keeps Space and Return
 * for itself, but one that was just clicked does not, or they would press it again.
 */
export function useTransportShortcuts(actions: Record<TransportAction, () => void>): void {
  const run = useEffectEvent((action: TransportAction) => actions[action]());

  useEffect(() => {
    let clicked: Element | null = null;
    const onPointerDown = (event: PointerEvent) => {
      clicked = clickedControl(event.target);
    };
    const onPressKey = (event: KeyboardEvent) => {
      if (event.key === "Tab") clicked = null;
      const action = transportActionForPressKey(event);
      if (!action || isBounceActive()) return;
      const target = event.target instanceof Element ? event.target : null;
      if (action === "go-to-start" && (takesLetters(target) || target?.closest(TAKES_RETURN))) {
        return;
      }
      if (
        isTransportBlockedTarget(domElementToTransportNode(target === clicked ? null : target))
      ) {
        return;
      }

      event.preventDefault();
      // Before a focused clip gets the key and selects only itself.
      event.stopPropagation();
      run(action);
    };
    // After the on-screen keyboard, which plays notes with the same letters.
    const onLetter = (event: KeyboardEvent) => {
      if (event.defaultPrevented || isBounceActive() || takesLetters(event.target)) return;
      const action = transportActionForLetter(event);
      if (!action) return;
      event.preventDefault();
      run(action);
    };

    window.addEventListener("pointerdown", onPointerDown, { capture: true });
    window.addEventListener("keydown", onPressKey, { capture: true });
    window.addEventListener("keydown", onLetter);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown, { capture: true });
      window.removeEventListener("keydown", onPressKey, { capture: true });
      window.removeEventListener("keydown", onLetter);
    };
  }, []);
}
