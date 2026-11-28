"use client";

import { useEffect, useMemo, useRef } from "react";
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

  return (
    <div
      className="editor-score-staff"
      ref={hostRef}
      role="img"
      aria-label={
        model
          ? `Staff notation, ${model.measures.length} measures, ${model.clef} clef`
          : "No staff notation"
      }
      onClick={(event) => {
        const host = hostRef.current;
        if (!host) return;
        const bounds = host.getBoundingClientRect();
        const x = event.clientX - bounds.left + host.scrollLeft;
        const y = event.clientY - bounds.top + host.scrollTop;
        const hit = hitsRef.current.find(
          (candidate) =>
            x >= candidate.x &&
            x <= candidate.x + candidate.width &&
            y >= candidate.y &&
            y <= candidate.y + candidate.height,
        );
        if (!hit) {
          if (!event.shiftKey && !event.metaKey && !event.ctrlKey) {
            onNoteIdsSelect([], false);
          }
          return;
        }
        onNoteIdsSelect(hit.noteIds, event.shiftKey || event.metaKey || event.ctrlKey);
      }}
    />
  );
}
