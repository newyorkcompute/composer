"use client";

import { useEffect, useRef, type RefObject } from "react";
import { EditorChoices } from "@/components/ui/editor-chrome";
import type { DetailView } from "@/lib/editor/detail-track";

const VIEWS: readonly { value: DetailView; label: string }[] = [
  { value: "clip", label: "Clip" },
  { value: "devices", label: "Devices" },
];

export function DetailViewTabs({
  view,
  onViewChange,
  takesFocusRef,
}: {
  view: DetailView;
  onViewChange: (view: DetailView) => void;
  /** Each view has its own copy of these tabs. Set when the next copy takes over the focus. */
  takesFocusRef: RefObject<boolean>;
}) {
  const groupRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!takesFocusRef.current) return;
    takesFocusRef.current = false;
    groupRef.current?.querySelector<HTMLElement>("[aria-checked=true]")?.focus();
  }, [takesFocusRef]);

  return (
    <EditorChoices
      ref={groupRef}
      editor="detail-tab"
      label="Detail view"
      choices={VIEWS}
      value={view}
      onValueChange={(next) => {
        // Not after a click, so that Space still plays the song.
        takesFocusRef.current = groupRef.current?.querySelector(":focus-visible") != null;
        onViewChange(next);
      }}
    />
  );
}
