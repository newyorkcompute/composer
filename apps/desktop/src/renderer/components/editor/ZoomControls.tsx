"use client";

import { ArrowDownUp, ArrowLeftRight } from "lucide-react";
import { Separator } from "@/components/ui/separator";
import { useArrangementZoom } from "@/hooks/useArrangementZoom";
import { ZoomGroup } from "./ZoomGroup";

const GESTURE_HELP =
  "Shift+wheel scrolls horizontally · Cmd/Ctrl+wheel zooms time · Option/Alt+wheel zooms track height";

export function ZoomControls() {
  const {
    horizontalZoomPercent,
    verticalZoomPercent,
    zoomHorizontal,
    zoomVertical,
    resetHorizontalZoom,
    resetVerticalZoom,
  } = useArrangementZoom();

  return (
    <>
      <Separator orientation="vertical" className="mx-1 h-5" />
      <ZoomGroup
        label="Time"
        icon={<ArrowLeftRight size={12} />}
        percent={horizontalZoomPercent}
        onZoomIn={() => zoomHorizontal("in")}
        onZoomOut={() => zoomHorizontal("out")}
        onReset={resetHorizontalZoom}
        tooltip={`Time zoom · ${GESTURE_HELP}`}
      />
      <ZoomGroup
        label="Track height"
        icon={<ArrowDownUp size={12} />}
        percent={verticalZoomPercent}
        onZoomIn={() => zoomVertical("in")}
        onZoomOut={() => zoomVertical("out")}
        onReset={resetVerticalZoom}
        tooltip={`Track height zoom · ${GESTURE_HELP}`}
      />
    </>
  );
}
