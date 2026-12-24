import type { TrackAutomationTarget } from "@composer/song/automation-targets";
import { clampAutomationTargetValue } from "@composer/song/automation-targets";
import {
  AUTOMATION_BEAT_EPSILON,
  type TrackAutomationLane,
} from "@composer/song/track-automation";

export type AutomationDisplayVertex = {
  beat: number;
  value: number;
};

/** Polyline vertices for lane overlay (hold → step → linear → hold). */
export function buildAutomationDisplayPolyline(input: {
  lane: TrackAutomationLane | undefined;
  baseValue: number;
  projectEndBeat: number;
  target: TrackAutomationTarget;
}): AutomationDisplayVertex[] {
  const endBeat = Math.max(0, input.projectEndBeat);
  const baseValue = clampAutomationTargetValue(input.target, input.baseValue);
  const lane = input.lane;

  if (!lane || !lane.enabled || lane.points.length === 0) {
    return [
      { beat: 0, value: baseValue },
      { beat: endBeat, value: baseValue },
    ];
  }

  const points = lane.points;
  const first = points[0]!;
  const vertices: AutomationDisplayVertex[] = [{ beat: 0, value: baseValue }];

  if (first.beat > AUTOMATION_BEAT_EPSILON) {
    vertices.push({ beat: first.beat, value: baseValue });
  }
  vertices.push({ beat: first.beat, value: clampAutomationTargetValue(input.target, first.value) });

  for (let index = 1; index < points.length; index += 1) {
    const point = points[index]!;
    vertices.push({
      beat: point.beat,
      value: clampAutomationTargetValue(input.target, point.value),
    });
  }

  const last = points[points.length - 1]!;
  const holdValue = clampAutomationTargetValue(input.target, last.value);
  if (endBeat > last.beat + AUTOMATION_BEAT_EPSILON) {
    vertices.push({ beat: endBeat, value: holdValue });
  } else if (Math.abs(endBeat - last.beat) <= AUTOMATION_BEAT_EPSILON) {
    const tail = vertices[vertices.length - 1];
    if (tail) tail.beat = endBeat;
  }

  return vertices;
}

export function automationDisplayPolylineToPath(
  vertices: readonly AutomationDisplayVertex[],
  mapPoint: (vertex: AutomationDisplayVertex) => { x: number; y: number },
): string {
  if (vertices.length === 0) return "";
  const first = mapPoint(vertices[0]!);
  let path = `M ${first.x} ${first.y}`;
  for (let index = 1; index < vertices.length; index += 1) {
    const point = mapPoint(vertices[index]!);
    path += ` L ${point.x} ${point.y}`;
  }
  return path;
}
