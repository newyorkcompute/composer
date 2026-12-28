import type { PieceBeats } from "./arrange-bars";
import {
  evaluateAutomationAtBeat,
  type TrackAutomationLane,
  type TrackAutomationPoint,
} from "./track-automation";
import type { Beat } from "./types";

const EPSILON = 1e-6;

/** How long a curve takes to jump where two pieces meet. Two points can't share a beat. */
const JUMP_BEATS = 1 / 64;

/** Points that only hold a value may turn out not to be needed. */
type Point = TrackAutomationPoint & { holds?: true };

/** Every piece keeps the values it played with, whatever comes before it now. */
export function arrangeLane(
  lane: TrackAutomationLane,
  baseValue: number,
  pieces: readonly PieceBeats[],
  createId: () => string,
): TrackAutomationLane {
  if (lane.points.length === 0) return lane;
  const valueAt = (points: readonly Point[], beat: Beat) =>
    evaluateAutomationAtBeat({ lane: { ...lane, enabled: true, points }, baseValue, beat });
  const hold = (beat: Beat, value: number): Point => ({ id: createId(), beat, value, holds: true });

  const [first] = lane.points;
  // Until its first point, a lane leaves the track's own value alone.
  const source: Point[] =
    first!.beat > JUMP_BEATS
      ? [hold(0, baseValue), hold(first!.beat - JUMP_BEATS, baseValue), ...lane.points]
      : [...lane.points];

  const usedIds = new Set<string>();
  const arranged = pieces.flatMap(({ from, to, moveBy }, index) => {
    const inside = source.filter(({ beat }) => beat >= from - EPSILON && beat < to - EPSILON);
    const start = inside[0];
    if (!start || start.beat > from + EPSILON) inside.unshift(hold(from, valueAt(source, from)));
    if (to !== Infinity && inside.at(-1)!.beat < to - JUMP_BEATS - EPSILON) {
      const next = pieces[index + 1];
      const nextFollows = next !== undefined && next.from + next.moveBy <= to + moveBy + EPSILON;
      if (!nextFollows) inside.push(hold(to, valueAt(source, to)));
      else if (!isSame(valueAt(source, to), valueAt(source, next.from))) {
        inside.push(hold(to - JUMP_BEATS, valueAt(source, to - JUMP_BEATS)));
      }
    }
    return inside.map((point): Point => {
      const id = usedIds.has(point.id) ? createId() : point.id;
      usedIds.add(id);
      return { ...point, id, beat: Math.max(0, point.beat + moveBy) };
    });
  });
  return {
    ...lane,
    points: withoutIdleHolds(arranged, valueAt).map(({ id, beat, value }) => ({ id, beat, value })),
  };
}

function withoutIdleHolds(
  points: readonly Point[],
  valueAt: (points: readonly Point[], beat: Beat) => number,
): Point[] {
  let kept = [...points];
  for (const point of points) {
    if (!point.holds) continue;
    const index = kept.indexOf(point);
    const without = kept.toSpliced(index, 1);
    const halfway = [kept[index - 1], kept[index + 1]].flatMap((neighbor) =>
      neighbor && Math.abs(neighbor.beat - point.beat) > JUMP_BEATS + EPSILON
        ? [(neighbor.beat + point.beat) / 2]
        : [],
    );
    const changesNothing = [point.beat, ...halfway].every((beat) =>
      isSame(valueAt(kept, beat), valueAt(without, beat)),
    );
    if (changesNothing) kept = without;
  }
  return kept;
}

function isSame(a: number, b: number): boolean {
  return Math.abs(a - b) <= EPSILON * Math.max(1, Math.abs(a));
}
