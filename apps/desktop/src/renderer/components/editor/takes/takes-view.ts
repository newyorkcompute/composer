import type { Beat } from "@composer/song";

/** What every row of takes draws with. */
export interface TakesView {
  tempoBpm: number;
  cacheNamespace: string;
  accentColor?: string;
  pixelsPerBeat: number;
}

/** Turns the place of the pointer into a beat to cut at. */
export type CutAt = (beat: Beat, isFree: boolean) => Beat;
