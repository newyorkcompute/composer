import { useEffect, useRef, type RefObject } from "react";

/**
 * Keeps keyboard focus on a group of tabs that the view they open shows its own copy of.
 * The copies share `takesFocusRef`, which is set when the next one takes over the focus.
 */
export function useTabFocus(takesFocusRef: RefObject<boolean>) {
  const groupRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!takesFocusRef.current) return;
    takesFocusRef.current = false;
    groupRef.current?.querySelector<HTMLElement>("[aria-checked=true]")?.focus();
  }, [takesFocusRef]);

  return {
    groupRef,
    /** Call it right before the view changes. */
    handOver: () => {
      // Not after a click, so that Space still plays the song.
      takesFocusRef.current = groupRef.current?.querySelector(":focus-visible") != null;
    },
  };
}
