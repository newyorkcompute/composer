"use client";

import { useRef } from "react";
import { useImperativePlayhead } from "@/hooks/useImperativePlayhead";

export function ClipLanePlayhead({ pixelsPerBeat }: { pixelsPerBeat: number }) {
  const playheadRef = useRef<HTMLDivElement>(null);
  useImperativePlayhead(playheadRef, { pixelsPerBeat });

  return <div ref={playheadRef} className="editor-playhead" aria-hidden />;
}
