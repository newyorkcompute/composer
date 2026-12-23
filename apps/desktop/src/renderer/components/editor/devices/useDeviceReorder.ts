import { useEffect, useRef, useState, type PointerEvent } from "react";
import { moveTrackInsert, type TrackInserts } from "@composer/desktop/shared/track-inserts";

/** Drag a device along its row. The sound changes when it is dropped. */
export function useDeviceReorder(inserts: TrackInserts, onMove: (next: TrackInserts) => void) {
  const rowRef = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<{ insertId: string; toIndex: number } | null>(null);
  const stopRef = useRef<(() => void) | null>(null);
  useEffect(() => () => stopRef.current?.(), []);

  const beginDrag = (event: PointerEvent<HTMLElement>, insertId: string) => {
    if (event.button !== 0) return;
    stopRef.current?.();
    const { pointerId } = event;
    const fromIndex = inserts.findIndex(({ id }) => id === insertId);
    let toIndex = fromIndex;

    // On the window, because the card moves in the page while it is dragged.
    const listeners = new AbortController();
    const { signal } = listeners;
    const stop = () => {
      listeners.abort();
      stopRef.current = null;
      setDrag(null);
    };
    stopRef.current = stop;
    setDrag({ insertId, toIndex });

    window.addEventListener(
      "pointermove",
      (move) => {
        if (move.pointerId !== pointerId) return;
        const cards = [...(rowRef.current?.querySelectorAll<HTMLElement>("[data-device-id]") ?? [])];
        const index = cards.findIndex((card) => card.dataset.deviceId === insertId);
        const isPast = (card: HTMLElement | undefined, direction: 1 | -1) => {
          if (!card) return false;
          const { left, width } = card.getBoundingClientRect();
          return (move.clientX - (left + width / 2)) * direction > 0;
        };
        if (isPast(cards[index + 1], 1)) toIndex = index + 1;
        else if (isPast(cards[index - 1], -1)) toIndex = index - 1;
        else return;
        // react-doctor-disable-next-line react-doctor/rerender-transitions-scroll -- only runs when the device passes a neighbour
        setDrag({ insertId, toIndex });
      },
      { signal },
    );
    window.addEventListener(
      "pointerup",
      (up) => {
        if (up.pointerId !== pointerId) return;
        stop();
        if (toIndex !== fromIndex) onMove(moveTrackInsert(inserts, insertId, toIndex));
      },
      { signal },
    );
    window.addEventListener("pointercancel", stop, { signal });
    window.addEventListener(
      "keydown",
      (key) => {
        if (key.key !== "Escape") return;
        key.preventDefault();
        key.stopPropagation();
        stop();
      },
      { signal, capture: true },
    );
  };

  return {
    rowRef,
    beginDrag,
    draggedId: drag?.insertId ?? null,
    ordered: drag ? moveTrackInsert(inserts, drag.insertId, drag.toIndex) : inserts,
  };
}
