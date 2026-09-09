"use client";

import { ArrowDownUp, ArrowLeftRight } from "lucide-react";
import { Slider } from "@/components/ui/slider";
import { useArrangementZoom } from "@/hooks/useArrangementZoom";
import {
  MAX_PIXELS_PER_BEAT,
  MAX_TRACK_ROW_HEIGHT,
  MIN_TRACK_ROW_HEIGHT,
} from "@/lib/editor/zoom";

const GESTURE_HELP =
  "Shift+wheel scrolls horizontally · Cmd/Ctrl+wheel zooms time · Option/Alt+wheel zooms track height";

export function ZoomControls() {
  const {
    pixelsPerBeat,
    trackRowHeight,
    minPixelsPerBeat,
    horizontalZoomPercent,
    verticalZoomPercent,
    setPixelsPerBeat,
    setTrackRowHeight,
    resetHorizontalZoom,
    resetVerticalZoom,
  } = useArrangementZoom();

  return (
    <>
      <div className="editor-zoom-capsule" role="group" aria-label="Zoom controls">
        <label
          className="editor-zoom-slider-row"
          title={`Track height zoom · ${GESTURE_HELP} · Double-click to reset`}
          onDoubleClick={resetVerticalZoom}
        >
          <ArrowDownUp size={14} aria-hidden />
          <Slider
            className="editor-zoom-slider"
            min={MIN_TRACK_ROW_HEIGHT}
            max={MAX_TRACK_ROW_HEIGHT}
            step={1}
            value={[trackRowHeight]}
            onValueChange={([value]) => setTrackRowHeight(value)}
            aria-label="Track height zoom"
            aria-valuetext={`${verticalZoomPercent}%`}
          />
        </label>
        <span className="editor-zoom-divider" aria-hidden />
        <label
          className="editor-zoom-slider-row"
          title={`Time zoom · ${GESTURE_HELP} · Double-click to reset`}
          onDoubleClick={resetHorizontalZoom}
        >
          <ArrowLeftRight size={14} aria-hidden />
          <Slider
            className="editor-zoom-slider"
            min={minPixelsPerBeat}
            max={MAX_PIXELS_PER_BEAT}
            step={1}
            value={[pixelsPerBeat]}
            onValueChange={([value]) => setPixelsPerBeat(value)}
            aria-label="Time zoom"
            aria-valuetext={`${horizontalZoomPercent}%`}
          />
        </label>
      </div>
    </>
  );
}
