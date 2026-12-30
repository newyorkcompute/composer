"use client";

import { EditorChoices } from "@/components/ui/editor-chrome";
import type { DetailView } from "@/lib/editor/detail-track";

const VIEWS: readonly { value: DetailView; label: string }[] = [
  { value: "clip", label: "Clip" },
  { value: "devices", label: "Devices" },
];

export function DetailViewTabs({
  view,
  onViewChange,
}: {
  view: DetailView;
  onViewChange: (view: DetailView) => void;
}) {
  return (
    <EditorChoices
      editor="detail-tab"
      label="Detail view"
      choices={VIEWS}
      value={view}
      onValueChange={onViewChange}
    />
  );
}
