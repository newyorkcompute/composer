import type { Track } from "@/lib/project";

/** Whether a track is heard under standard mute/solo rules. */
export function isTrackAudible(track: Track, tracks: readonly Track[]): boolean {
  const anySolo = tracks.some((t) => t.solo);
  if (anySolo) return track.solo && !track.mute;
  return !track.mute;
}
