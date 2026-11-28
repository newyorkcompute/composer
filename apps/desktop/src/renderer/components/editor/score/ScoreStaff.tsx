"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  type KeyboardEvent,
  type MouseEvent,
} from "react";
import type { ScoreModel } from "@/lib/score";
import {
  renderScoreModelToSvg,
  type ScoreRenderHit,
} from "@/lib/score/render-vexflow";

export type ScoreStaffProps = {
  model: ScoreModel | null;
  selectedNoteIds: readonly string[];
  onNoteIdsSelect: (noteIds: readonly string[], additive: boolean) => void;
};

function hitAtPoint(
  hits: readonly ScoreRenderHit[],
  x: number,
  y: number,
): ScoreRenderHit | undefined {
  return hits.find(
    (candidate) =>
      x >= candidate.x &&
      x <= candidate.x + candidate.width &&
      y >= candidate.y &&
      y <= candidate.y + candidate.height,
  );
}

export function ScoreStaff({
  model,
  selectedNoteIds,
  onNoteIdsSelect,
}: ScoreStaffProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const hitsRef = useRef<ScoreRenderHit[]>([]);
  const selectedSet = useMemo(
    () => new Set(selectedNoteIds),
    [selectedNoteIds],
  );

  useEffect(() => {
    const host = hostRef.current;
    if (!host || !model) {
      if (host) host.replaceChildren();
      hitsRef.current = [];
      return;
    }
    const result = renderScoreModelToSvg(host, model, {
      selectedNoteIds: selectedSet,
    });
    hitsRef.current = result.hits;
  }, [model, selectedSet]);

  const selectFromPointer = useCallback(
    (event: MouseEvent<HTMLDivElement>) => {
      const host = hostRef.current;
      if (!host) return;
      const bounds = host.getBoundingClientRect();
      const x = event.clientX - bounds.left + host.scrollLeft;
      const y = event.clientY - bounds.top + host.scrollTop;
      const hit = hitAtPoint(hitsRef.current, x, y);
      const additive = event.shiftKey || event.metaKey || event.ctrlKey;
      if (!hit) {
        if (!additive) onNoteIdsSelect([], false);
        return;
      }
      onNoteIdsSelect(hit.noteIds, additive);
    },
    [onNoteIdsSelect],
  );

  const handleKeyDown = useCallback(
    (event: KeyboardEvent<HTMLDivElement>) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onNoteIdsSelect([], false);
        return;
      }
      if (event.key === "Enter" || event.key === " ") {
        // Clear selection when activating the focused staff (no pointer target).
        event.preventDefault();
        onNoteIdsSelect([], false);
      }
    },
    [onNoteIdsSelect],
  );

  return (
    <div
      className="editor-score-staff"
      ref={hostRef}
      role="group"
      tabIndex={0}
      aria-label={
        model
          ? `Staff notation, ${model.measures.length} measures, ${model.clef} clef`
          : "No staff notation"
      }
      onClick={selectFromPointer}
      onKeyDown={handleKeyDown}
    />
  );
}
