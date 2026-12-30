"use client";

import { useRef, type PointerEvent } from "react";
import type { HitPlace } from "@/lib/editor/clip-timeline";
import { cn } from "@composer/ui/lib/utils";

/** A shaky click should select a hit, not move it. */
const DRAG_THRESHOLD_PX = 3;

interface HitMarkerProps {
  id: string;
  left: number;
  place: HitPlace;
  isSelected: boolean;
  onSelect: () => void;
  /** `isFree` while the user holds the key that turns snapping off. */
  onDrag: (clientX: number, isFree: boolean) => void;
  onDrop: () => void;
  onCancel: () => void;
}

export function HitMarker({
  id,
  left,
  place,
  isSelected,
  onSelect,
  onDrag,
  onDrop,
  onCancel,
}: HitMarkerProps) {
  const drag = useRef<{ startX: number; grabX: number; isMoving: boolean } | null>(null);

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    const { left: markerLeft, width } = event.currentTarget.getBoundingClientRect();
    drag.current = {
      startX: event.clientX,
      grabX: event.clientX - (markerLeft + width / 2),
      isMoving: false,
    };
    onSelect();
  };
  const onPointerMove = (event: PointerEvent) => {
    if (!drag.current) return;
    drag.current.isMoving ||=
      Math.abs(event.clientX - drag.current.startX) >= DRAG_THRESHOLD_PX;
    if (drag.current.isMoving) {
      onDrag(event.clientX - drag.current.grabX, event.metaKey || event.ctrlKey);
    }
  };
  const endDrag = (finish: () => void) => () => {
    if (drag.current?.isMoving) finish();
    drag.current = null;
  };

  return (
    <div
      id={id}
      // eslint-disable-next-line no-restricted-syntax -- a hit drawn over the waveform
      role="option"
      aria-selected={isSelected}
      aria-label={`Hit at ${place.position}, ${place.timing}`}
      className={cn("editor-hit-marker", place.isLoose && "is-loose")}
      style={{ "--hit-left": `${left}px` }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag(onDrop)}
      onPointerCancel={endDrag(onCancel)}
      onDoubleClick={(event) => event.stopPropagation()}
    />
  );
}
