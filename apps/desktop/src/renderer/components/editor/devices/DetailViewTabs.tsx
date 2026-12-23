"use client";

import { EditorButton } from "@/components/ui/editor-chrome";
import type { DetailView } from "@/lib/editor/detail-track";

const VIEWS: readonly { view: DetailView; label: string }[] = [
  { view: "clip", label: "Clip" },
  { view: "devices", label: "Devices" },
];

export function DetailViewTabs({
  view,
  onViewChange,
}: {
  view: DetailView;
  onViewChange: (view: DetailView) => void;
}) {
  return (
    <div className="editor-detail-tabs" role="group" aria-label="Detail view">
      {VIEWS.map((option) => (
        <EditorButton
          key={option.view}
          editor="detail-tab"
          aria-pressed={option.view === view}
          onClick={() => onViewChange(option.view)}
        >
          {option.label}
        </EditorButton>
      ))}
    </div>
  );
}
