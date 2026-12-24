"use client";

import { useEffect, useMemo, useRef } from "react";
import type { ClipTiming } from "@composer/desktop/shared/clip-timing";
import type { TimeSignature } from "@composer/desktop/shared/time-signature";
import { useArrangementSession } from "@/hooks/useArrangementSession";
import { useClipTiming } from "@/hooks/useClipTiming";
import { useClipTimingZoom } from "@/hooks/useClipTimingZoom";
import { clipTimeline } from "@/lib/editor/clip-timeline";
import type { AudioClip } from "@/lib/project";
import { ClipTimingBar } from "./ClipTimingBar";
import { ClipTimingView } from "./ClipTimingView";

interface ClipTimingEditorProps {
  clip: AudioClip;
  tempoBpm: number;
  timeSignature: TimeSignature;
  cacheNamespace: string;
  /** The track's color. */
  accentColor?: string;
  onTimingChange: (timing: ClipTiming | undefined) => void;
}

/** The waveform of a clip with a marker on every hit, to move hits onto the beat. */
export function ClipTimingEditor({
  clip,
  tempoBpm,
  timeSignature,
  cacheNamespace,
  accentColor,
  onTimingChange,
}: ClipTimingEditorProps) {
  const { snapMode, clipHeardAsRecorded, setClipHeardAsRecorded } =
    useArrangementSession();
  const timeline = useMemo(
    () => clipTimeline(clip, tempoBpm, snapMode, timeSignature),
    [timeSignature, clip, snapMode, tempoBpm],
  );
  const edits = useClipTiming(clip, timeline, (timing) => {
    // Whoever edits wants to hear the edit.
    setClipHeardAsRecorded(null);
    onTimingChange(timing);
  });
  const scrollRef = useRef<HTMLDivElement>(null);
  const zoom = useClipTimingZoom(scrollRef, clip.durationBeats);
  const isHeardAsRecorded = clipHeardAsRecorded === clip.id;

  // Comparing ends with the editor, or the clip would keep playing without its edits.
  useEffect(() => () => setClipHeardAsRecorded(null), [setClipHeardAsRecorded]);

  return (
    <div className="editor-clip-timing">
      <ClipTimingBar
        edits={edits}
        timeline={timeline}
        timeSignature={timeSignature}
        zoom={zoom}
        isHeardAsRecorded={isHeardAsRecorded}
        onHearAsRecordedChange={(isOn) => setClipHeardAsRecorded(isOn ? clip.id : null)}
      />
      <ClipTimingView
        clip={clip}
        tempoBpm={tempoBpm}
        timeSignature={timeSignature}
        cacheNamespace={cacheNamespace}
        accentColor={accentColor}
        edits={edits}
        timeline={timeline}
        isSnapping={snapMode !== "off"}
        zoom={zoom}
        scrollRef={scrollRef}
        isHeardAsRecorded={isHeardAsRecorded}
      />
    </div>
  );
}
