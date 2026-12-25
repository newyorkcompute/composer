"use client";

import { stemProgressLabel, useStemProgress } from "@/lib/stems/stem-progress";

/** How far splitting stems has come, whether a button or the chat started it. */
export function StemProgressStatus() {
  const progress = useStemProgress();
  return (
    progress && (
      <span className="editor-arrangement-problem tabular-nums">{stemProgressLabel(progress)}</span>
    )
  );
}
