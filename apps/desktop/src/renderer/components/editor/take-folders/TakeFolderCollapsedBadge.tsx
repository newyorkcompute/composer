"use client";

import type { CSSProperties, PointerEvent as ReactPointerEvent } from "react";
import { HORIZONTAL_ZOOM_PREVIEW_SCALE_VAR } from "@/lib/editor/zoom";

export type TakeFolderCollapsedBadgeProps = {
  takeCount: number;
  onExpand: () => void;
  clipLeftPx: number;
};

export function TakeFolderCollapsedBadge({
  takeCount,
  onExpand,
  clipLeftPx,
}: TakeFolderCollapsedBadgeProps) {
  const label = `${takeCount} take${takeCount === 1 ? "" : "s"}`;

  const handlePointerDown = (event: ReactPointerEvent<HTMLButtonElement>) => {
    event.preventDefault();
    event.stopPropagation();
    onExpand();
  };

  const style = {
    "--clip-badge-left": `calc(${clipLeftPx}px + 6px * var(${HORIZONTAL_ZOOM_PREVIEW_SCALE_VAR}, 1))`,
  } as CSSProperties;

  return (
    <button
      type="button"
      className="editor-clip-take-badge"
      style={style}
      aria-label={`Expand ${label}`}
      title={`Expand ${label}`}
      onPointerDown={handlePointerDown}
      onClick={(event) => {
        event.preventDefault();
        event.stopPropagation();
      }}
    >
      {label}
    </button>
  );
}