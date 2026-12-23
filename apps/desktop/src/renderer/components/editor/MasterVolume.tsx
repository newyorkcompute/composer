"use client";

import { useEffect, useRef, useState } from "react";
import { Slider } from "@/components/ui/slider";
import { useProjectContent } from "@/hooks/useProjectStore";
import {
  formatTrackVolumeDb,
  formatTrackVolumeValue,
  linearTrackVolumeToDb,
} from "@/lib/audio/track-volume";

export function MasterVolume() {
  const { project, dispatch } = useProjectContent();
  const [draft, setDraft] = useState(project.masterVolume);
  const isDraggingRef = useRef(false);
  const draftDb = linearTrackVolumeToDb(draft);

  useEffect(() => {
    if (!isDraggingRef.current) setDraft(project.masterVolume);
  }, [project.masterVolume]);

  const cancelDrag = () => {
    isDraggingRef.current = false;
    setDraft(project.masterVolume);
  };

  return (
    <div className="editor-master-volume">
      <span className="editor-master-volume-label">Master</span>
      <Slider
        editor="master"
        min={0}
        max={1}
        step={0.01}
        value={[draft]}
        onValueChange={([volume]) => setDraft(volume)}
        onValueCommit={([volume]) => {
          isDraggingRef.current = false;
          setDraft(volume);
          dispatch({ type: "SET_MASTER_VOLUME", volume });
        }}
        onPointerDown={() => {
          isDraggingRef.current = true;
        }}
        onKeyDown={(event) => {
          event.stopPropagation();
          if (event.key === "Escape") {
            event.preventDefault();
            cancelDrag();
          }
        }}
        onBlur={cancelDrag}
        aria-label="Master volume"
        aria-valuetext={formatTrackVolumeDb(draftDb)}
      />
      <span className="editor-track-volume-value" aria-hidden>
        {formatTrackVolumeValue(draftDb)}
      </span>
    </div>
  );
}
