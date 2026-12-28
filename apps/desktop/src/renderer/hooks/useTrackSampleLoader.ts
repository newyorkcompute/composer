"use client";

import { createContext, use } from "react";
import type { SoundSource } from "@/lib/editor/import-source";
import type { SampleTarget } from "@/lib/editor/load-track-sample";

export type LoadTrackSample = (target: SampleTarget, source: SoundSource) => void;

export const TrackSampleLoaderContext = createContext<LoadTrackSample>(() => {});

/** Loads a sound onto a track's keys or pads, and reports how that went above the arrangement. */
export function useTrackSampleLoader(): LoadTrackSample {
  return use(TrackSampleLoaderContext);
}
