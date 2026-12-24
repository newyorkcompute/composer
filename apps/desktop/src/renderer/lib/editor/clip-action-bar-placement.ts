import type { AudioClip, MidiClip, Track } from "@/lib/project";

/** About as wide as the bar gets, so it can avoid covering another clip. */
const BAR_WIDTH_PX = 460;

/** Under the clip, unless that covers another clip and there is room above. */
export function clipActionBarSide(
  clip: MidiClip | AudioClip,
  tracks: readonly Track[],
  pixelsPerBeat: number,
): "above" | "below" {
  const trackIndex = tracks.findIndex(({ id }) => id === clip.trackId);
  const endBeat = clip.startBeat + BAR_WIDTH_PX / pixelsPerBeat;
  const isFree = (track: Track | undefined) =>
    !track?.clips.some(
      (other) =>
        other.startBeat < endBeat &&
        other.startBeat + other.durationBeats > clip.startBeat,
    );
  if (isFree(tracks[trackIndex + 1])) return "below";
  return trackIndex > 0 && isFree(tracks[trackIndex - 1]) ? "above" : "below";
}
