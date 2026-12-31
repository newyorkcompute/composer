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
  // Together, so that a zoom right after a new minimum is limited by that one and not the last.
  const [{ pixelsPerBeat, minPixelsPerBeat }, setHorizontal] = useState({
    pixelsPerBeat: DEFAULT_PIXELS_PER_BEAT,
    minPixelsPerBeat: MIN_PIXELS_PER_BEAT,
  });
  const [trackRowHeight, setTrackRowHeightState] = useState(DEFAULT_TRACK_ROW_HEIGHT);

  const setPixelsPerBeat = useCallback((value: number) => {
    setHorizontal(({ minPixelsPerBeat: min }) => ({
      pixelsPerBeat: Math.max(min, clampPixelsPerBeat(value)),
      minPixelsPerBeat: min,
    }));
  }, []);

  const setMinPixelsPerBeat = useCallback((value: number) => {
    const min = clampPixelsPerBeat(value);
    setHorizontal((current) => ({
      pixelsPerBeat: Math.max(min, current.pixelsPerBeat),
      minPixelsPerBeat: min,
    }));
  }, []);

  const setTrackRowHeight = useCallback((value: number) => {
    setTrackRowHeightState(clampTrackRowHeight(value));
  }, []);

  const zoomHorizontal = useCallback((direction: "in" | "out") => {
    setHorizontal(({ pixelsPerBeat: current, minPixelsPerBeat: min }) => ({
      pixelsPerBeat: stepZoom(current, direction, min, MAX_PIXELS_PER_BEAT),
      minPixelsPerBeat: min,
    }));
  }, []);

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
