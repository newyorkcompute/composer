"use client";

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import {
  clampPixelsPerBeat,
  clampTrackRowHeight,
  DEFAULT_PIXELS_PER_BEAT,
  DEFAULT_TRACK_ROW_HEIGHT,
  MAX_PIXELS_PER_BEAT,
  MAX_TRACK_ROW_HEIGHT,
  MIN_PIXELS_PER_BEAT,
  MIN_TRACK_ROW_HEIGHT,
  stepZoom,
  zoomPercent,
} from "@/lib/editor/zoom";

type ArrangementZoomContextValue = {
  pixelsPerBeat: number;
  trackRowHeight: number;
  minPixelsPerBeat: number;
  verticalZoomPercent: number;
  setPixelsPerBeat: (value: number) => void;
  setMinPixelsPerBeat: (value: number) => void;
  setTrackRowHeight: (value: number) => void;
  zoomHorizontal: (direction: "in" | "out") => void;
  zoomVertical: (direction: "in" | "out") => void;
  resetVerticalZoom: () => void;
};

const ArrangementZoomContext = createContext<ArrangementZoomContextValue | null>(
  null,
);

export function ArrangementZoomProvider({ children }: { children: ReactNode }) {
  const [pixelsPerBeat, setPixelsPerBeatState] = useState(DEFAULT_PIXELS_PER_BEAT);
  const [trackRowHeight, setTrackRowHeightState] = useState(DEFAULT_TRACK_ROW_HEIGHT);
  const [minPixelsPerBeat, setMinPixelsPerBeatState] = useState(MIN_PIXELS_PER_BEAT);

  const setPixelsPerBeat = useCallback((value: number) => {
    setPixelsPerBeatState(Math.max(minPixelsPerBeat, clampPixelsPerBeat(value)));
  }, [minPixelsPerBeat]);

  const setMinPixelsPerBeat = useCallback((value: number) => {
    const nextMin = clampPixelsPerBeat(value);
    setMinPixelsPerBeatState(nextMin);
    setPixelsPerBeatState((current) => Math.max(nextMin, current));
  }, []);

  const setTrackRowHeight = useCallback((value: number) => {
    setTrackRowHeightState(clampTrackRowHeight(value));
  }, []);

  const zoomHorizontal = useCallback((direction: "in" | "out") => {
    setPixelsPerBeatState((current) =>
      stepZoom(current, direction, minPixelsPerBeat, MAX_PIXELS_PER_BEAT),
    );
  }, [minPixelsPerBeat]);

  const zoomVertical = useCallback((direction: "in" | "out") => {
    setTrackRowHeightState((current) =>
      stepZoom(current, direction, MIN_TRACK_ROW_HEIGHT, MAX_TRACK_ROW_HEIGHT),
    );
  }, []);

  const resetVerticalZoom = useCallback(() => {
    setTrackRowHeightState(DEFAULT_TRACK_ROW_HEIGHT);
  }, []);

  const value = useMemo(
    () => ({
      pixelsPerBeat,
      trackRowHeight,
      minPixelsPerBeat,
      verticalZoomPercent: zoomPercent(trackRowHeight, DEFAULT_TRACK_ROW_HEIGHT),
      setPixelsPerBeat,
      setMinPixelsPerBeat,
      setTrackRowHeight,
      zoomHorizontal,
      zoomVertical,
      resetVerticalZoom,
    }),
    [
      pixelsPerBeat,
      trackRowHeight,
      minPixelsPerBeat,
      setPixelsPerBeat,
      setMinPixelsPerBeat,
      setTrackRowHeight,
      zoomHorizontal,
      zoomVertical,
      resetVerticalZoom,
    ],
  );

  return (
    <ArrangementZoomContext.Provider value={value}>
      {children}
    </ArrangementZoomContext.Provider>
  );
}

export function useArrangementZoom(): ArrangementZoomContextValue {
  const ctx = useContext(ArrangementZoomContext);
  if (!ctx) {
    throw new Error("useArrangementZoom must be used within ArrangementZoomProvider");
  }
  return ctx;
}
