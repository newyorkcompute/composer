"use client";

import type { CSSProperties, ReactNode } from "react";

export type TakeFolderLaneClipProps = {
  children: ReactNode;
  laneTopPx: number;
  laneHeightPx: number;
  /** Horizontal position vars for badge alignment (raw px, same as ClipBlock). */
  clipLeftPx: number;
  clipWidthPx: number;
  badge?: ReactNode;
};

export function TakeFolderLaneClip({
  children,
  laneTopPx,
  laneHeightPx,
  clipLeftPx,
  clipWidthPx,
  badge,
}: TakeFolderLaneClipProps) {
  const stackStyle = {
    "--take-stack-left": `${clipLeftPx}px`,
    "--take-stack-width": `${clipWidthPx}px`,
    "--take-stack-top": `${laneTopPx}px`,
    "--take-stack-height": `${laneHeightPx}px`,
  } as CSSProperties;

  return (
    <div className="editor-take-folder-clip-stack" style={stackStyle}>
      {children}
      {badge}
    </div>
  );
}