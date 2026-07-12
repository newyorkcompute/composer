/** Freeze the playhead at the live transport beat when stopping playback. */
export function resolveStopBeat(
  state: "stopped" | "playing" | "paused",
  markerBeat: number,
  transportBeat: number,
): number {
  return state === "playing" ? transportBeat : markerBeat;
}
