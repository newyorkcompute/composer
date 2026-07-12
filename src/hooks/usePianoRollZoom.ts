"use client";

import { useCallback, useMemo, useState } from "react";
import {
  clampPianoPixelsPerBeat,
  clampPianoRowHeight,
  DEFAULT_PIANO_PIXELS_PER_BEAT,
  DEFAULT_PIANO_ROW_HEIGHT,
  pianoHorizontalZoomPercent,
  pianoVerticalZoomPercent,
  stepPianoHorizontalZoom,
  stepPianoVerticalZoom,
} from "@/lib/editor/piano-roll-zoom";

export function usePianoRollZoom() {
  const [pixelsPerBeat, setPixelsPerBeatState] = useState(
    DEFAULT_PIANO_PIXELS_PER_BEAT,
  );
  const [rowHeight, setRowHeightState] = useState(DEFAULT_PIANO_ROW_HEIGHT);

  const setPixelsPerBeat = useCallback((value: number) => {
    setPixelsPerBeatState(clampPianoPixelsPerBeat(value));
  }, []);

  const setRowHeight = useCallback((value: number) => {
    setRowHeightState(clampPianoRowHeight(value));
  }, []);

  const zoomHorizontal = useCallback((direction: "in" | "out") => {
    setPixelsPerBeatState((current) => stepPianoHorizontalZoom(current, direction));
  }, []);

  const zoomVertical = useCallback((direction: "in" | "out") => {
    setRowHeightState((current) => stepPianoVerticalZoom(current, direction));
  }, []);

  const resetHorizontalZoom = useCallback(() => {
    setPixelsPerBeatState(DEFAULT_PIANO_PIXELS_PER_BEAT);
  }, []);

  const resetVerticalZoom = useCallback(() => {
    setRowHeightState(DEFAULT_PIANO_ROW_HEIGHT);
  }, []);

  return useMemo(
    () => ({
      pixelsPerBeat,
      rowHeight,
      horizontalZoomPercent: pianoHorizontalZoomPercent(pixelsPerBeat),
      verticalZoomPercent: pianoVerticalZoomPercent(rowHeight),
      setPixelsPerBeat,
      setRowHeight,
      zoomHorizontal,
      zoomVertical,
      resetHorizontalZoom,
      resetVerticalZoom,
    }),
    [
      pixelsPerBeat,
      rowHeight,
      setPixelsPerBeat,
      setRowHeight,
      zoomHorizontal,
      zoomVertical,
      resetHorizontalZoom,
      resetVerticalZoom,
    ],
  );
}
