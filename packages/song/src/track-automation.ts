import { z } from "zod";
import {
  clampAutomationTargetValue,
  getAutomationTargetSpec,
  hasAutomationTarget,
  interpolateAutomation,
  isAutomationTarget,
  type TrackAutomationTarget,
} from "./automation-targets";
import type { TrackInserts } from "./track-inserts";

/**
 * Track automation lanes and points (project-persisted).
 *
 * Empty lanes (zero points) always evaluate to the track base value regardless of
 * `enabled`; the flag only affects lanes that contain points. Authoring may persist
 * an enabled empty lane until points are added or the lane is cleared.
 *
 * Phase 3 will keep automation point selection and the active visible lane in renderer
 * session state only — not in persisted project Selection.
 */

export const MAX_AUTOMATION_POINTS_PER_LANE = 512;
export const MAX_AUTOMATION_LANES_PER_TRACK = 256;
export const MAX_AUTOMATION_SCHEDULE_POINTS = 514;

export const AUTOMATION_POINT_ID_PREFIX = "ap-";
export const MAX_AUTOMATION_POINT_ID_LENGTH = 128;

/**
 * Beats within this distance are treated as identical for ordering, upsert, and
 * collision resolution. Keep smaller than musical grid resolution you intend to author.
 */
export const AUTOMATION_BEAT_EPSILON = 1e-9;

/**
 * Maximum absolute error allowed between beat-domain evaluation and scheduled
 * automation knots at window boundaries (seconds derived from tempo only).
 */
export const AUTOMATION_SCHEDULE_PARITY_TOLERANCE = 1e-6;

const idSchema = z.string().trim().min(1).max(MAX_AUTOMATION_POINT_ID_LENGTH);
const beatSchema = z.number().finite().min(0).max(1_000_000);

export interface TrackAutomationPoint {
  id: string;
  beat: number;
  value: number;
}

export interface TrackAutomationLane<
  TTarget extends string = TrackAutomationTarget,
> {
  target: TTarget;
  enabled: boolean;
  interpolation: "linear";
  points: readonly TrackAutomationPoint[];
}

export type TrackAutomation = readonly TrackAutomationLane[];

export type { TrackAutomationTarget } from "./automation-targets";

export type TrackAutomationScheduleKnotMethod = "set" | "linear" | "exponential";

export type TrackAutomationScheduleInitial = {
  timeSeconds: number;
  value: number;
};

export type TrackAutomationSchedulePoint = {
  timeSeconds: number;
  value: number;
  method: TrackAutomationScheduleKnotMethod;
};

export type TrackAutomationSchedule = {
  initial: TrackAutomationScheduleInitial;
  points: TrackAutomationSchedulePoint[];
};

export type AutomationPointInput = {
  id?: string;
  beat: number;
  value: number;
};

export type AutomationMutationReason =
  | "lane_cap"
  | "point_cap"
  | "missing_lane"
  | "missing_point"
  | "unsupported_target"
  | "invalid_input"
  | "duplicate_id";

export type AutomationMutationResult = {
  automation: TrackAutomation;
  changed: boolean;
  reason?: AutomationMutationReason;
};

const trackAutomationTargetSchema = z.custom<TrackAutomationTarget>(
  (target) => typeof target === "string" && isAutomationTarget(target),
  { message: "unknown automation target" },
);

export const trackAutomationPointSchema = z
  .object({
    id: idSchema,
    beat: beatSchema,
    value: z.number().finite(),
  })
  .strict();

function valueInRangeForTarget(target: TrackAutomationTarget, value: number): boolean {
  if (!Number.isFinite(value)) return false;
  return clampAutomationTargetValue(target, value) === value;
}

function pointsAreStrictlySortedUnique(
  points: readonly TrackAutomationPoint[],
): boolean {
  for (let index = 1; index < points.length; index += 1) {
    const previous = points[index - 1]!;
    const current = points[index]!;
    if (current.beat - previous.beat <= AUTOMATION_BEAT_EPSILON) return false;
  }
  return true;
}

function pointIdsAreUnique(points: readonly TrackAutomationPoint[]): boolean {
  const ids = new Set<string>();
  for (const point of points) {
    if (ids.has(point.id)) return false;
    ids.add(point.id);
  }
  return true;
}

function laneValuesInRange(lane: TrackAutomationLane): boolean {
  if (!isAutomationTarget(lane.target)) return false;
  return lane.points.every((point) => valueInRangeForTarget(lane.target, point.value));
}

export const trackAutomationLaneSchema = z
  .object({
    target: trackAutomationTargetSchema,
    enabled: z.boolean(),
    interpolation: z.literal("linear"),
    points: z.array(trackAutomationPointSchema).max(MAX_AUTOMATION_POINTS_PER_LANE),
  })
  .strict()
  .refine((lane) => pointsAreStrictlySortedUnique(lane.points), {
    message: "automation points must be strictly sorted by beat with unique positions",
  })
  .refine((lane) => pointIdsAreUnique(lane.points), {
    message: "automation point ids must be unique within a lane",
  })
  .refine((lane) => laneValuesInRange(lane), {
    message: "automation point values must be within target range",
  });

export const trackAutomationSchema = z
  .array(trackAutomationLaneSchema)
  .max(MAX_AUTOMATION_LANES_PER_TRACK)
  .refine(
    (lanes) => {
      const targets = new Set(lanes.map((lane) => lane.target));
      return targets.size === lanes.length;
    },
    { message: "automation lanes must have unique targets" },
  );

export function createDefaultTrackAutomation(): TrackAutomation {
  return [];
}

export function cloneTrackAutomation(automation: TrackAutomation): TrackAutomation {
  return automation.map((lane) => ({
    ...lane,
    points: lane.points.map((point) => ({ ...point })),
  }));
}

export function createAutomationPointId(
  createId: () => string = () => crypto.randomUUID(),
): string | null {
  let core: string;
  try {
    core = createId().trim();
  } catch {
    return null;
  }
  if (!core) return null;

  const maxCoreLength = MAX_AUTOMATION_POINT_ID_LENGTH - AUTOMATION_POINT_ID_PREFIX.length;
  if (core.length > maxCoreLength) {
    core = core.slice(0, maxCoreLength);
  }

  const id = `${AUTOMATION_POINT_ID_PREFIX}${core}`;
  return idSchema.safeParse(id).success ? id : null;
}

export function clampAutomationBeat(
  beat: number,
  projectEndBeat?: number,
): number {
  if (!Number.isFinite(beat)) return 0;
  const globalMax = 1_000_000;
  const end =
    projectEndBeat !== undefined && Number.isFinite(projectEndBeat)
      ? Math.min(globalMax, Math.max(0, projectEndBeat))
      : globalMax;
  return Math.min(end, Math.max(0, beat));
}

function beatsEqual(left: number, right: number): boolean {
  return Math.abs(left - right) <= AUTOMATION_BEAT_EPSILON;
}

function resolveMutationTarget(target: string): TrackAutomationTarget | null {
  return isAutomationTarget(target) ? target : null;
}

function resolveAuthoringBeat(beat: number, projectEndBeat: number): number | null {
  if (!Number.isFinite(beat) || !Number.isFinite(projectEndBeat)) return null;
  return clampAutomationBeat(beat, projectEndBeat);
}

function resolveAuthoringValue(
  target: TrackAutomationTarget,
  value: number,
): number | null {
  if (!Number.isFinite(value)) return null;
  return clampAutomationTargetValue(target, value);
}

function parseSuppliedAutomationPointId(
  id: string | undefined,
): { ok: true; id?: string } | { ok: false } {
  if (id === undefined) return { ok: true };
  const trimmed = id.trim();
  if (!trimmed) return { ok: false };
  return idSchema.safeParse(trimmed).success ? { ok: true, id: trimmed } : { ok: false };
}

function sortAutomationPoints(
  points: readonly TrackAutomationPoint[],
): TrackAutomationPoint[] {
  return [...points].sort((left, right) => left.beat - right.beat);
}

function normalizeLanePoints(
  target: TrackAutomationTarget,
  points: readonly TrackAutomationPoint[],
): TrackAutomationPoint[] {
  const sorted = sortAutomationPoints(points);
  const byBeat = new Map<number, TrackAutomationPoint>();
  for (const point of sorted) {
    const beat = clampAutomationBeat(point.beat);
    const value = clampAutomationTargetValue(target, point.value);
    let beatKey = beat;
    for (const existingBeat of byBeat.keys()) {
      if (beatsEqual(existingBeat, beat)) {
        beatKey = existingBeat;
        break;
      }
    }
    byBeat.set(beatKey, {
      id: byBeat.get(beatKey)?.id ?? point.id,
      beat: beatKey,
      value,
    });
  }
  return sortAutomationPoints([...byBeat.values()]);
}

export function normalizeTrackAutomationLane(
  lane: TrackAutomationLane,
): TrackAutomationLane | null {
  if (!isAutomationTarget(lane.target)) return null;
  return {
    target: lane.target,
    enabled: lane.enabled,
    interpolation: "linear",
    points: normalizeLanePoints(lane.target, lane.points),
  };
}

export function normalizeTrackAutomation(
  automation: TrackAutomation,
): TrackAutomation {
  const byTarget = new Map<TrackAutomationTarget, TrackAutomationLane>();
  for (const lane of automation) {
    const normalized = normalizeTrackAutomationLane(lane);
    if (normalized) byTarget.set(normalized.target, normalized);
  }
  return [...byTarget.values()].slice(0, MAX_AUTOMATION_LANES_PER_TRACK);
}

/** Drops the curves of devices that are gone. */
export function withoutOrphanedLanes(
  automation: TrackAutomation,
  inserts: TrackInserts,
): TrackAutomation {
  const kept = automation.filter(({ target }) => hasAutomationTarget(inserts, target));
  return kept.length === automation.length ? automation : kept;
}

export function getAutomationLane(
  automation: TrackAutomation,
  target: TrackAutomationTarget,
): TrackAutomationLane | undefined {
  return automation.find((lane) => lane.target === target);
}

export function evaluateAutomationAtBeat(input: {
  lane: TrackAutomationLane | undefined;
  baseValue: number;
  beat: number;
}): number {
  const { lane } = input;
  const baseValue = Number.isFinite(input.baseValue) ? input.baseValue : 0;
  const beat = clampAutomationBeat(input.beat);

  if (!lane || lane.points.length === 0 || !lane.enabled) {
    if (lane && isAutomationTarget(lane.target)) {
      return clampAutomationTargetValue(lane.target, baseValue);
    }
    return baseValue;
  }

  const target = lane.target;
  const points = lane.points;

  for (const point of points) {
    if (beatsEqual(point.beat, beat)) {
      return clampAutomationTargetValue(target, point.value);
    }
  }

  const first = points[0]!;
  if (beat < first.beat) {
    return clampAutomationTargetValue(target, baseValue);
  }

  const last = points[points.length - 1]!;
  if (beat > last.beat) {
    return clampAutomationTargetValue(target, last.value);
  }

  for (let index = 0; index < points.length - 1; index += 1) {
    const left = points[index]!;
    const right = points[index + 1]!;
    if (beat > left.beat && beat < right.beat) {
      const span = right.beat - left.beat;
      if (span <= AUTOMATION_BEAT_EPSILON) {
        return clampAutomationTargetValue(target, right.value);
      }
      const t = (beat - left.beat) / span;
      return interpolateAutomation(target, left.value, right.value, t);
    }
  }

  return clampAutomationTargetValue(target, baseValue);
}

function classifyScheduleKnotMethod(input: {
  lane: TrackAutomationLane;
  baseValue: number;
  fromBeat: number;
  toBeat: number;
}): TrackAutomationScheduleKnotMethod {
  if (input.toBeat - input.fromBeat <= AUTOMATION_BEAT_EPSILON) {
    return "set";
  }

  const firstPoint = input.lane.points[0]!;
  if (
    input.fromBeat < firstPoint.beat - AUTOMATION_BEAT_EPSILON &&
    input.toBeat <= firstPoint.beat + AUTOMATION_BEAT_EPSILON
  ) {
    return "set";
  }

  const midBeat = (input.fromBeat + input.toBeat) / 2;
  const expectedMid = evaluateAutomationAtBeat({
    lane: input.lane,
    baseValue: input.baseValue,
    beat: midBeat,
  });
  const fromValue = evaluateAutomationAtBeat({
    lane: input.lane,
    baseValue: input.baseValue,
    beat: input.fromBeat,
  });
  const toValue = evaluateAutomationAtBeat({
    lane: input.lane,
    baseValue: input.baseValue,
    beat: input.toBeat,
  });
  const { target } = input.lane;
  const straightMid = interpolateAutomation(target, fromValue, toValue, 0.5);
  if (Math.abs(expectedMid - straightMid) > AUTOMATION_SCHEDULE_PARITY_TOLERANCE) return "set";
  return getAutomationTargetSpec(target).scale === "log" ? "exponential" : "linear";
}

export function buildTrackAutomationSchedule(input: {
  lane: TrackAutomationLane | undefined;
  baseValue: number;
  windowStartBeat: number;
  windowEndBeat: number;
  secondsPerBeat: number;
}): TrackAutomationSchedule {
  const windowStartBeat = clampAutomationBeat(input.windowStartBeat);
  const windowEndBeat = clampAutomationBeat(input.windowEndBeat);
  const secondsPerBeat = Number.isFinite(input.secondsPerBeat) && input.secondsPerBeat > 0
    ? input.secondsPerBeat
    : 0;

  const initialValue = evaluateAutomationAtBeat({
    lane: input.lane,
    baseValue: input.baseValue,
    beat: windowStartBeat,
  });

  const initial = { timeSeconds: 0, value: initialValue };
  if (
    !input.lane ||
    !input.lane.enabled ||
    input.lane.points.length === 0 ||
    secondsPerBeat <= 0 ||
    windowEndBeat <= windowStartBeat
  ) {
    return { initial, points: [] };
  }

  const beatToTime = (beat: number) => (beat - windowStartBeat) * secondsPerBeat;
  const points: TrackAutomationSchedulePoint[] = [];
  let anchorBeat = windowStartBeat;

  const addKnot = (beat: number, method?: TrackAutomationScheduleKnotMethod) => {
    const timeSeconds = beatToTime(beat);
    if (timeSeconds <= 0) return;
    const value = evaluateAutomationAtBeat({
      lane: input.lane,
      baseValue: input.baseValue,
      beat,
    });
    const resolvedMethod =
      method ??
      classifyScheduleKnotMethod({
        lane: input.lane!,
        baseValue: input.baseValue,
        fromBeat: anchorBeat,
        toBeat: beat,
      });
    const last = points[points.length - 1];
    if (last && Math.abs(last.timeSeconds - timeSeconds) <= AUTOMATION_SCHEDULE_PARITY_TOLERANCE) {
      points[points.length - 1] = { timeSeconds, value, method: resolvedMethod };
    } else if (points.length < MAX_AUTOMATION_SCHEDULE_POINTS) {
      points.push({ timeSeconds, value, method: resolvedMethod });
    }
    anchorBeat = beat;
  };

  for (const point of input.lane.points) {
    if (point.beat <= windowStartBeat + AUTOMATION_BEAT_EPSILON) continue;
    if (point.beat > windowEndBeat + AUTOMATION_BEAT_EPSILON) break;
    addKnot(point.beat);
  }

  if (windowEndBeat > anchorBeat + AUTOMATION_BEAT_EPSILON) {
    const endValue = evaluateAutomationAtBeat({
      lane: input.lane,
      baseValue: input.baseValue,
      beat: windowEndBeat,
    });
    const anchorValue = evaluateAutomationAtBeat({
      lane: input.lane,
      baseValue: input.baseValue,
      beat: anchorBeat,
    });
    if (Math.abs(endValue - anchorValue) > AUTOMATION_SCHEDULE_PARITY_TOLERANCE) {
      addKnot(windowEndBeat);
    }
  }

  points.sort((left, right) => left.timeSeconds - right.timeSeconds);
  return { initial, points: points.slice(0, MAX_AUTOMATION_SCHEDULE_POINTS) };
}

function lanesEqual(left: TrackAutomation, right: TrackAutomation): boolean {
  return trackAutomationSignature(left) === trackAutomationSignature(right);
}

function withLane(
  automation: TrackAutomation,
  target: TrackAutomationTarget,
  nextLane: TrackAutomationLane | null,
): TrackAutomation {
  const remaining = automation.filter((lane) => lane.target !== target);
  if (!nextLane || nextLane.points.length === 0) {
    return remaining;
  }
  const normalized = normalizeTrackAutomationLane(nextLane);
  if (!normalized) return remaining;
  return normalizeTrackAutomation([...remaining, normalized]);
}

function ensureLane(
  automation: TrackAutomation,
  target: TrackAutomationTarget,
): { automation: TrackAutomation; lane: TrackAutomationLane; created: boolean } {
  const existing = getAutomationLane(automation, target);
  if (existing) {
    return { automation, lane: existing, created: false };
  }
  if (automation.length >= MAX_AUTOMATION_LANES_PER_TRACK) {
    return {
      automation,
      lane: {
        target,
        enabled: true,
        interpolation: "linear",
        points: [],
      },
      created: false,
    };
  }
  const lane: TrackAutomationLane = {
    target,
    enabled: true,
    interpolation: "linear",
    points: [],
  };
  return {
    automation: [...automation, lane],
    lane,
    created: true,
  };
}

export function upsertAutomationPoint(input: {
  automation: TrackAutomation;
  target: string;
  point: AutomationPointInput;
  projectEndBeat: number;
  createId?: () => string;
}): AutomationMutationResult {
  const target = resolveMutationTarget(input.target);
  if (!target) {
    return { automation: input.automation, changed: false, reason: "unsupported_target" };
  }

  const beat = resolveAuthoringBeat(input.point.beat, input.projectEndBeat);
  if (beat === null) {
    return { automation: input.automation, changed: false, reason: "invalid_input" };
  }

  const value = resolveAuthoringValue(target, input.point.value);
  if (value === null) {
    return { automation: input.automation, changed: false, reason: "invalid_input" };
  }

  const parsedId = parseSuppliedAutomationPointId(input.point.id);
  if (!parsedId.ok) {
    return { automation: input.automation, changed: false, reason: "invalid_input" };
  }

  const ensured = ensureLane(input.automation, target);
  if (
    ensured.created === false &&
    !getAutomationLane(input.automation, target) &&
    input.automation.length >= MAX_AUTOMATION_LANES_PER_TRACK
  ) {
    return { automation: input.automation, changed: false, reason: "lane_cap" };
  }

  const lane = getAutomationLane(ensured.automation, target) ?? ensured.lane;
  const existingAtBeat = lane.points.find((point) => beatsEqual(point.beat, beat));
  const existingById = parsedId.id
    ? lane.points.find((point) => point.id === parsedId.id)
    : undefined;

  if (
    parsedId.id &&
    existingById &&
    !beatsEqual(existingById.beat, beat) &&
    !existingAtBeat
  ) {
    return { automation: input.automation, changed: false, reason: "duplicate_id" };
  }

  if (
    parsedId.id &&
    !existingById &&
    !existingAtBeat &&
    lane.points.some((point) => point.id === parsedId.id)
  ) {
    return { automation: input.automation, changed: false, reason: "duplicate_id" };
  }

  let nextPoints: TrackAutomationPoint[];
  if (existingAtBeat) {
    nextPoints = lane.points.map((point) =>
      beatsEqual(point.beat, beat)
        ? {
            id: existingAtBeat.id,
            beat,
            value,
          }
        : point,
    );
  } else if (existingById) {
    nextPoints = lane.points.map((point) =>
      point.id === existingById.id ? { ...point, beat, value } : point,
    );
  } else {
    if (lane.points.length >= MAX_AUTOMATION_POINTS_PER_LANE) {
      return { automation: input.automation, changed: false, reason: "point_cap" };
    }
    const generatedId = parsedId.id ?? createAutomationPointId(input.createId);
    if (!generatedId) {
      return { automation: input.automation, changed: false, reason: "invalid_input" };
    }
    if (lane.points.some((point) => point.id === generatedId)) {
      return { automation: input.automation, changed: false, reason: "duplicate_id" };
    }
    nextPoints = [
      ...lane.points,
      {
        id: generatedId,
        beat,
        value,
      },
    ];
  }

  const nextLane = normalizeTrackAutomationLane({
    ...lane,
    points: nextPoints,
  });
  if (!nextLane) {
    return { automation: input.automation, changed: false, reason: "unsupported_target" };
  }
  const nextAutomation = withLane(ensured.automation, target, nextLane);
  if (lanesEqual(nextAutomation, input.automation)) {
    return { automation: input.automation, changed: false };
  }
  return { automation: nextAutomation, changed: true };
}

/**
 * Draws a stretch of a curve. Points already between the first and the last new one go, and
 * the rest stay. A curve that was off starts afresh, so its old points don't come back.
 */
export function drawAutomationPoints(
  automation: TrackAutomation,
  target: TrackAutomationTarget,
  points: readonly Omit<TrackAutomationPoint, "id">[],
): AutomationMutationResult {
  const beats = points.map(({ beat }) => beat);
  const first = Math.min(...beats) - AUTOMATION_BEAT_EPSILON;
  const last = Math.max(...beats) + AUTOMATION_BEAT_EPSILON;
  const lane = getAutomationLane(automation, target);
  const kept = lane?.enabled
    ? lane.points.filter(({ beat }) => beat < first || beat > last)
    : [];
  if (kept.length + points.length > MAX_AUTOMATION_POINTS_PER_LANE) {
    return { automation, changed: false, reason: "point_cap" };
  }
  const drawn = points.map((point) => ({
    ...point,
    id: `${AUTOMATION_POINT_ID_PREFIX}${crypto.randomUUID()}`,
  }));
  return {
    automation: withLane(automation, target, {
      target,
      enabled: true,
      interpolation: "linear",
      points: [...kept, ...drawn],
    }),
    changed: true,
  };
}

export function moveAutomationPoint(input: {
  automation: TrackAutomation;
  target: string;
  pointId: string;
  beat: number;
  value?: number;
  projectEndBeat: number;
}): AutomationMutationResult {
  const target = resolveMutationTarget(input.target);
  if (!target) {
    return { automation: input.automation, changed: false, reason: "unsupported_target" };
  }

  if (!Number.isFinite(input.projectEndBeat)) {
    return { automation: input.automation, changed: false, reason: "invalid_input" };
  }

  const beat = resolveAuthoringBeat(input.beat, input.projectEndBeat);
  if (beat === null) {
    return { automation: input.automation, changed: false, reason: "invalid_input" };
  }

  const lane = getAutomationLane(input.automation, target);
  if (!lane) {
    return { automation: input.automation, changed: false, reason: "missing_lane" };
  }

  const moving = lane.points.find((point) => point.id === input.pointId);
  if (!moving) {
    return { automation: input.automation, changed: false, reason: "missing_point" };
  }

  const nextValue =
    input.value === undefined
      ? moving.value
      : resolveAuthoringValue(target, input.value);
  if (nextValue === null) {
    return { automation: input.automation, changed: false, reason: "invalid_input" };
  }

  const withoutMoving = lane.points.filter((point) => point.id !== input.pointId);
  const colliding = withoutMoving.find((point) => beatsEqual(point.beat, beat));
  const resolvedPoints = colliding
    ? withoutMoving.filter((point) => point.id !== colliding.id)
    : withoutMoving;

  const nextLane = normalizeTrackAutomationLane({
    ...lane,
    points: [...resolvedPoints, { ...moving, beat, value: nextValue }],
  });
  if (!nextLane) {
    return { automation: input.automation, changed: false, reason: "unsupported_target" };
  }
  const nextAutomation = withLane(input.automation, target, nextLane);
  if (lanesEqual(nextAutomation, input.automation)) {
    return { automation: input.automation, changed: false };
  }
  return { automation: nextAutomation, changed: true };
}

export function findAutomationPointAtBeat(
  lane: TrackAutomationLane | undefined,
  beat: number,
): TrackAutomationPoint | undefined {
  return lane?.points.find((point) => beatsEqual(point.beat, beat));
}

/** Clamp a requested beat delta so a selected group keeps relative spacing within project bounds. */
export function computeBoundedGroupBeatDelta(
  selectedBeats: readonly number[],
  requestedDelta: number,
  maxBeat: number,
): number {
  if (selectedBeats.length === 0 || !Number.isFinite(requestedDelta)) return 0;
  if (Math.abs(requestedDelta) <= AUTOMATION_BEAT_EPSILON) return 0;
  const min = Math.min(...selectedBeats);
  const max = Math.max(...selectedBeats);
  let delta = requestedDelta;
  if (min + delta < 0) delta = -min;
  if (max + delta > maxBeat) delta = maxBeat - max;
  if (Math.abs(delta) <= AUTOMATION_BEAT_EPSILON) return 0;
  return delta;
}

export function moveAutomationPoints(input: {
  automation: TrackAutomation;
  target: string;
  moves: readonly { pointId: string; beat: number; value?: number }[];
  projectEndBeat: number;
}): AutomationMutationResult {
  const target = resolveMutationTarget(input.target);
  if (!target) {
    return { automation: input.automation, changed: false, reason: "unsupported_target" };
  }

  if (!Number.isFinite(input.projectEndBeat) || input.moves.length === 0) {
    return { automation: input.automation, changed: false, reason: "invalid_input" };
  }

  if (input.moves.length > MAX_AUTOMATION_POINTS_PER_LANE) {
    return { automation: input.automation, changed: false, reason: "invalid_input" };
  }

  const moveIds = new Set<string>();
  for (const move of input.moves) {
    if (!move.pointId || moveIds.has(move.pointId)) {
      return { automation: input.automation, changed: false, reason: "invalid_input" };
    }
    moveIds.add(move.pointId);
  }

  const lane = getAutomationLane(input.automation, target);
  if (!lane) {
    return { automation: input.automation, changed: false, reason: "missing_lane" };
  }

  type ResolvedMove = { id: string; beat: number; value: number };
  const resolvedMoves: ResolvedMove[] = [];

  for (const move of input.moves) {
    const moving = lane.points.find((point) => point.id === move.pointId);
    if (!moving) {
      return { automation: input.automation, changed: false, reason: "missing_point" };
    }
    const beat = resolveAuthoringBeat(move.beat, input.projectEndBeat);
    if (beat === null) {
      return { automation: input.automation, changed: false, reason: "invalid_input" };
    }
    const nextValue =
      move.value === undefined
        ? moving.value
        : resolveAuthoringValue(target, move.value);
    if (nextValue === null) {
      return { automation: input.automation, changed: false, reason: "invalid_input" };
    }
    if (beatsEqual(moving.beat, beat) && Math.abs(moving.value - nextValue) <= 1e-9) {
      continue;
    }
    resolvedMoves.push({ id: moving.id, beat, value: nextValue });
  }

  if (resolvedMoves.length === 0) {
    return { automation: input.automation, changed: false };
  }

  let remaining = lane.points.filter((point) => !moveIds.has(point.id));
  const sortedMoves = [...resolvedMoves].sort(
    (left, right) => left.beat - right.beat || left.id.localeCompare(right.id),
  );

  for (const move of sortedMoves) {
    remaining = remaining.filter((point) => !beatsEqual(point.beat, move.beat));
    remaining.push({ id: move.id, beat: move.beat, value: move.value });
  }

  const nextLane = normalizeTrackAutomationLane({
    ...lane,
    points: remaining,
  });
  if (!nextLane) {
    return { automation: input.automation, changed: false, reason: "unsupported_target" };
  }
  const nextAutomation = withLane(input.automation, target, nextLane);
  if (lanesEqual(nextAutomation, input.automation)) {
    return { automation: input.automation, changed: false };
  }
  return { automation: nextAutomation, changed: true };
}

export function deleteAutomationPoints(input: {
  automation: TrackAutomation;
  target: string;
  pointIds: readonly string[];
}): AutomationMutationResult {
  const target = resolveMutationTarget(input.target);
  if (!target) {
    return { automation: input.automation, changed: false, reason: "unsupported_target" };
  }

  const lane = getAutomationLane(input.automation, target);
  if (!lane || input.pointIds.length === 0) {
    return { automation: input.automation, changed: false, reason: "missing_lane" };
  }

  const ids = new Set(input.pointIds);
  const nextPoints = lane.points.filter((point) => !ids.has(point.id));
  if (nextPoints.length === lane.points.length) {
    return { automation: input.automation, changed: false, reason: "missing_point" };
  }

  const nextLane = normalizeTrackAutomationLane({ ...lane, points: nextPoints });
  if (!nextLane) {
    return { automation: input.automation, changed: false, reason: "unsupported_target" };
  }
  const nextAutomation = withLane(input.automation, target, nextLane);
  return { automation: nextAutomation, changed: true };
}

export function setAutomationEnabled(input: {
  automation: TrackAutomation;
  target: string;
  enabled: boolean;
}): AutomationMutationResult {
  const target = resolveMutationTarget(input.target);
  if (!target) {
    return { automation: input.automation, changed: false, reason: "unsupported_target" };
  }

  const lane = getAutomationLane(input.automation, target);
  if (!lane) {
    if (!input.enabled) {
      return { automation: input.automation, changed: false, reason: "missing_lane" };
    }
    if (input.automation.length >= MAX_AUTOMATION_LANES_PER_TRACK) {
      return { automation: input.automation, changed: false, reason: "lane_cap" };
    }
    const nextAutomation = normalizeTrackAutomation([
      ...input.automation,
      {
        target,
        enabled: true,
        interpolation: "linear",
        points: [],
      },
    ]);
    return { automation: nextAutomation, changed: true };
  }

  if (lane.enabled === input.enabled) {
    return { automation: input.automation, changed: false };
  }

  if (lane.points.length === 0) {
    const nextAutomation = input.automation.map((candidate) =>
      candidate.target === target ? { ...candidate, enabled: input.enabled } : candidate,
    );
    return { automation: nextAutomation, changed: true };
  }

  const nextAutomation = withLane(input.automation, target, {
    ...lane,
    enabled: input.enabled,
  });
  return { automation: nextAutomation, changed: true };
}

export function clearAutomationLane(input: {
  automation: TrackAutomation;
  target: string;
}): AutomationMutationResult {
  const target = resolveMutationTarget(input.target);
  if (!target) {
    return { automation: input.automation, changed: false, reason: "unsupported_target" };
  }

  const lane = getAutomationLane(input.automation, target);
  if (!lane) {
    return { automation: input.automation, changed: false, reason: "missing_lane" };
  }

  const nextAutomation = input.automation.filter((candidate) => candidate.target !== input.target);
  if (nextAutomation.length === input.automation.length) {
    return { automation: input.automation, changed: false };
  }
  return { automation: nextAutomation, changed: true };
}

export function trackAutomationSignature(automation: TrackAutomation): string {
  return [...automation]
    .sort((left, right) => left.target.localeCompare(right.target))
    .map((lane) => {
      const points = lane.points
        .map((point) => `${point.id}@${point.beat}:${point.value}`)
        .join(",");
      return `${lane.target}:${lane.enabled ? 1 : 0}:${lane.interpolation}:${points}`;
    })
    .join("|");
}

/** Stable playback/mix fingerprint for committed automation state. */
export function trackAutomationPlaybackSignature(automation: TrackAutomation): string {
  return trackAutomationSignature(normalizeTrackAutomation(automation));
}

export function trackAutomationEqual(
  left: TrackAutomation,
  right: TrackAutomation,
): boolean {
  return trackAutomationSignature(left) === trackAutomationSignature(right);
}
