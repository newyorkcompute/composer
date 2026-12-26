"use client";

import { ArrowDownUp, Minus, Plus } from "lucide-react";
import { Button } from "@composer/ui/components/button";
import { EditorSlider } from "@/components/ui/editor-chrome";
import { useArrangementZoom } from "@/hooks/useArrangementZoom";
import {
  MAX_PIXELS_PER_BEAT,
  MAX_TRACK_ROW_HEIGHT,
  MIN_TRACK_ROW_HEIGHT,
} from "@/lib/editor/zoom";

const GESTURE_HELP =
  "Shift+wheel scrolls horizontally · Cmd/Ctrl+wheel zooms time · Option/Alt+wheel zooms track height";

export function ZoomControls({ onFitSong }: { onFitSong: () => void }) {
  const {
    pixelsPerBeat,
    trackRowHeight,
    minPixelsPerBeat,
    verticalZoomPercent,
    setTrackRowHeight,
    zoomHorizontal,
    resetVerticalZoom,
  } = useArrangementZoom();

  return (
    <div className="editor-zoom-controls" role="group" aria-label="Zoom controls">
      <label
        className="editor-zoom-row-height"
        title={`Track height · ${GESTURE_HELP} · Double-click to reset`}
        onDoubleClick={resetVerticalZoom}
      >
        <ArrowDownUp size={14} aria-hidden />
        <EditorSlider
          editor="zoom"
          min={MIN_TRACK_ROW_HEIGHT}
          max={MAX_TRACK_ROW_HEIGHT}
          step={1}
          value={[trackRowHeight]}
          onValueChange={([value]) => setTrackRowHeight(value)}
          aria-label="Track height zoom"
          aria-valuetext={`${verticalZoomPercent}%`}
        />
      </label>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        aria-label="Zoom out"
        title={GESTURE_HELP}
        disabled={pixelsPerBeat <= minPixelsPerBeat}
        focusableWhenDisabled
        onClick={() => zoomHorizontal("out")}
      >
        <Minus size={14} />
      </Button>
      <Button
        type="button"
        variant="secondary"
        size="sm"
        onClick={onFitSong}
      >
        Fit song
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        aria-label="Zoom in"
        title={GESTURE_HELP}
        disabled={pixelsPerBeat >= MAX_PIXELS_PER_BEAT}
        focusableWhenDisabled
        onClick={() => zoomHorizontal("in")}
      >
        <Plus size={14} />
      </Button>
    </div>
  );
}
