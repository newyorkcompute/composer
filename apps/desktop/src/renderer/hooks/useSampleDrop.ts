"use client";

import { useState, type DragEvent } from "react";
import { isImportDrag, readSoundSource } from "@/lib/editor/import-source";
import type { SampleTarget } from "@/lib/editor/load-track-sample";
import { useTrackSampleLoader } from "./useTrackSampleLoader";

/**
 * Loads a sound dropped on an element onto a track, instead of importing it as a clip.
 * `targetAt` says where, or null to leave the drag to the arrangement.
 */
export function useSampleDrop(targetAt: (event: DragEvent) => SampleTarget | null) {
  const loadSample = useTrackSampleLoader();
  const [target, setTarget] = useState<SampleTarget | null>(null);

  const noteDrag = (event: DragEvent) => {
    const next = isImportDrag(event.dataTransfer.types) ? targetAt(event) : null;
    setTarget((current) =>
      current?.trackId === next?.trackId && current?.pitch === next?.pitch ? current : next,
    );
    if (!next) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
  };

  return {
    /** Where a sound held over the element would go. */
    target,
    dropProps: {
      onDragEnter: noteDrag,
      onDragOver: noteDrag,
      onDragLeave: (event: DragEvent) => {
        const next = event.relatedTarget;
        if (!(next instanceof Node && event.currentTarget.contains(next))) setTarget(null);
      },
      onDrop: (event: DragEvent) => {
        setTarget(null);
        const next = targetAt(event);
        const source = next && readSoundSource(event.dataTransfer);
        if (!next || !source) return;
        event.preventDefault();
        loadSample(next, source);
      },
    },
  };
}
