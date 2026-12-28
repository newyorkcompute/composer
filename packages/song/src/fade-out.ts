import { volumeTargetOf } from "./automation-targets";
import { masterChannel } from "./device-channel";
import { songEndBeat } from "./song-end";
import { barBeats } from "./time-signature";
import {
  drawAutomationPoints,
  evaluateAutomationAtBeat,
  getAutomationLane,
  type TrackAutomation,
  type TrackAutomationPoint,
} from "./track-automation";
import type { Beat, Project } from "./types";

const LONGEST_FADE_BARS = 8;
/** A short song keeps most of its bars at full volume. */
const MOST_OF_SONG = 1 / 4;

/**
 * The curves of the whole mix, with its volume going down to silence at the end of the song.
 * Null when there is nothing to fade out, or no room for the points.
 */
export function fadeOutSong(project: Project): TrackAutomation | null {
  if (project.tracks.every(({ clips }) => clips.length === 0)) return null;

  const barLength = barBeats(project.timeSignature);
  const end = songEndBeat(project);

  const bars = Math.min(
    LONGEST_FADE_BARS,
    Math.max(1, Math.floor((end / barLength) * MOST_OF_SONG)),
  );
  const start = end - bars * barLength;
  const master = masterChannel(project);
  const target = volumeTargetOf(master);
  const drawnLane = getAutomationLane(master.automation, target);
  const lane = drawnLane && { ...drawnLane, points: pointsBeforeFade(drawnLane.points, end) };
  const drawn = drawAutomationPoints(
    master.automation.map((other) => (lane && other === drawnLane ? lane : other)),
    target,
    [
      { beat: start, value: evaluateAutomationAtBeat({ lane, baseValue: master.volume, beat: start }) },
      { beat: end, value: 0 },
    ],
  );
  return drawn.changed ? drawn.automation : null;
}

/**
 * Leaves out the end of an earlier fade-out, which may be in the middle of the song by now, and
 * later points, which would bring the sound back while echoes ring out.
 */
function pointsBeforeFade(points: readonly TrackAutomationPoint[], end: Beat) {
  const before = points.filter(({ beat }) => beat <= end);
  return before.at(-1)?.value === 0 ? before.slice(0, -1) : before;
}
