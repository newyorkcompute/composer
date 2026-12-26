"use client";

import type { PointerEventHandler } from "react";
import { sendersOf, type Project, type SharedEffect } from "@composer/song";
import { cn } from "@composer/ui/lib/utils";

/** The arrangement beside a shared effect's header. It says which tracks use the effect. */
export function SharedEffectLane({
  effect,
  project,
  isSelected,
  trackRowHeight,
  onPointerDown,
}: {
  effect: SharedEffect;
  project: Project;
  isSelected: boolean;
  trackRowHeight: number;
  onPointerDown: PointerEventHandler<HTMLDivElement>;
}) {
  const users = sendersOf(project).filter(({ sends }) => sends?.[effect.id]);
  return (
    <div
      className={cn("editor-clip-row editor-group-lane", isSelected && "is-selected")}
      style={{ "--clip-row-height": `${trackRowHeight}px` }}
      role="group"
      onPointerDown={onPointerDown}
      aria-label={`${effect.name} lane`}
    >
      <span className="editor-group-lane-count">
        {users.length > 0
          ? `Used by ${users.map(({ name }) => name).join(", ")}`
          : "No tracks use this yet"}
      </span>
    </div>
  );
}
