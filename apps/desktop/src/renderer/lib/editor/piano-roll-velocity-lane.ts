import type { MidiNote } from "@composer/song";
import { MIDI_VELOCITY_MAX } from "../music/validation";
import { beatToPx } from "./zoom";

export const VELOCITY_LANE_HEIGHT = 48;
/** Room above the loudest bar, so it doesn't touch the lane's edge. */
const LANE_TOP_PADDING_PX = 4;
const BAR_HEIGHT_RANGE = VELOCITY_LANE_HEIGHT - LANE_TOP_PADDING_PX;
const GRAB_DISTANCE_PX = 8;

export function velocityToBarHeight(velocity: number): number {
  return (velocity / MIDI_VELOCITY_MAX) * BAR_HEIGHT_RANGE;
}

export function dragToVelocityDelta(deltaYPx: number): number {
  return Math.round((-deltaYPx / BAR_HEIGHT_RANGE) * MIDI_VELOCITY_MAX);
}

/**
 * The note whose bar is nearest the pointer. Notes of a chord share one spot, so a
 * selected note wins there, then the one whose bar ends closest to the pointer.
 */
export function velocityNoteAtPoint(input: {
  notes: readonly MidiNote[];
  selectedIds: ReadonlySet<string>;
  clipStartBeat: number;
  pixelsPerBeat: number;
  x: number;
  y: number;
}): MidiNote | null {
  const rank = (note: MidiNote) => [
    Math.round(
      Math.abs(beatToPx(note.startBeat - input.clipStartBeat, input.pixelsPerBeat) - input.x),
    ),
    input.selectedIds.has(note.id) ? 0 : 1,
    Math.abs(VELOCITY_LANE_HEIGHT - velocityToBarHeight(note.velocity) - input.y),
  ];
  const [nearest] = input.notes
    .map((note) => ({ note, rank: rank(note) }))
    .filter(({ rank: [distance] }) => distance <= GRAB_DISTANCE_PX)
    .sort((a, b) => {
      const tie = a.rank.findIndex((value, index) => value !== b.rank[index]);
      return tie === -1 ? 0 : a.rank[tie] - b.rank[tie];
    });
  return nearest?.note ?? null;
}
