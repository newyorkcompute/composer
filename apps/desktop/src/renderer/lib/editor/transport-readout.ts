import { beatsToDurationSeconds } from "@composer/song/audio-clip-alignment";

/** How far into the song a beat is, in minutes and seconds, such as `01:05`. */
export function transportClock(projectBeat: number, tempo: number): string {
  // A beat that comes back from seconds can be a hair under the second it sits on.
  const total = Math.max(0, Math.floor(beatsToDurationSeconds(projectBeat, tempo) + 0.001));
  const minutes = String(Math.floor(total / 60)).padStart(2, "0");
  const seconds = String(total % 60).padStart(2, "0");
  return `${minutes}:${seconds}`;
}
