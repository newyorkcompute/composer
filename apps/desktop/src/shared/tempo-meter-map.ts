import { z } from "zod";

/**
 * Project tempo and meter maps (mid-song changes).
 *
 * - `tempo` / `timeSignature` on Project mirror the origin points (beat 0 / bar 0).
 * - Tempo points are step changes (no ramps in v12).
 * - Meter points take effect at integer bar boundaries.
 * - Origin points are required and cannot be deleted.
 */

export const TEMPO_BPM_MIN = 20;
export const TEMPO_BPM_MAX = 300;
export const MAX_TEMPO_MAP_POINTS = 256;
export const MAX_METER_MAP_POINTS = 256;
export const TEMPO_MAP_POINT_ID_PREFIX = "tmp-";
export const METER_MAP_POINT_ID_PREFIX = "mmp-";
export const MAX_TEMPO_METER_POINT_ID_LENGTH = 128;
export const TEMPO_METER_BEAT_EPSILON = 1e-9;

export interface TimeSignature {
  beatsPerBar: number;
  beatUnit: number;
}

export interface TempoMapPoint {
  id: string;
  beat: number;
  bpm: number;
}

export interface MeterMapPoint {
  id: string;
  bar: number;
  timeSignature: TimeSignature;
}

export type TempoMap = readonly TempoMapPoint[];
export type MeterMap = readonly MeterMapPoint[];

export type TempoMeterMutationReason =
  | "point_cap"
  | "missing_point"
  | "invalid_input"
  | "duplicate_id"
  | "origin_required"
  | "origin_locked";

export type TempoMapMutationResult = {
  tempoMap: TempoMap;
  changed: boolean;
  reason?: TempoMeterMutationReason;
};

export type MeterMapMutationResult = {
  meterMap: MeterMap;
  changed: boolean;
  reason?: TempoMeterMutationReason;
};

const idSchema = z.string().trim().min(1).max(MAX_TEMPO_METER_POINT_ID_LENGTH);
const beatSchema = z.number().finite().min(0).max(1_000_000);
const barSchema = z.number().int().min(0).max(100_000);

export const timeSignatureSchema = z.object({
  beatsPerBar: z.number().int().min(1).max(32),
  beatUnit: z.number().int().min(1).max(32),
});

export const tempoMapPointSchema = z
  .object({
    id: idSchema,
    beat: beatSchema,
    bpm: z.number().finite().min(TEMPO_BPM_MIN).max(TEMPO_BPM_MAX),
  })
  .strict();

export const meterMapPointSchema = z
  .object({
    id: idSchema,
    bar: barSchema,
    timeSignature: timeSignatureSchema,
  })
  .strict();

function beatsEqual(left: number, right: number): boolean {
  return Math.abs(left - right) <= TEMPO_METER_BEAT_EPSILON;
}

function barsEqual(left: number, right: number): boolean {
  return left === right;
}

function tempoPointsSortedUnique(points: readonly TempoMapPoint[]): boolean {
  for (let index = 1; index < points.length; index += 1) {
    const previous = points[index - 1]!;
    const current = points[index]!;
    if (current.beat - previous.beat <= TEMPO_METER_BEAT_EPSILON) return false;
  }
  return true;
}

function meterPointsSortedUnique(points: readonly MeterMapPoint[]): boolean {
  for (let index = 1; index < points.length; index += 1) {
    const previous = points[index - 1]!;
    const current = points[index]!;
    if (current.bar <= previous.bar) return false;
  }
  return true;
}

function pointIdsUnique(ids: readonly string[]): boolean {
  return new Set(ids).size === ids.length;
}

export const tempoMapSchema = z
  .array(tempoMapPointSchema)
  .min(1)
  .max(MAX_TEMPO_MAP_POINTS)
  .refine((points) => points[0]!.beat === 0, {
    message: "tempo map must start at beat 0",
  })
  .refine((points) => tempoPointsSortedUnique(points), {
    message: "tempo map points must be strictly sorted by beat",
  })
  .refine((points) => pointIdsUnique(points.map((point) => point.id)), {
    message: "tempo map point ids must be unique",
  });

export const meterMapSchema = z
  .array(meterMapPointSchema)
  .min(1)
  .max(MAX_METER_MAP_POINTS)
  .refine((points) => points[0]!.bar === 0, {
    message: "meter map must start at bar 0",
  })
  .refine((points) => meterPointsSortedUnique(points), {
    message: "meter map points must be strictly sorted by bar",
  })
  .refine((points) => pointIdsUnique(points.map((point) => point.id)), {
    message: "meter map point ids must be unique",
  });

export function clampTempoBpm(bpm: number): number {
  if (!Number.isFinite(bpm)) return TEMPO_BPM_MIN;
  return Math.min(TEMPO_BPM_MAX, Math.max(TEMPO_BPM_MIN, bpm));
}

export function clampTempoBeat(beat: number, projectEndBeat?: number): number {
  if (!Number.isFinite(beat)) return 0;
  const globalMax = 1_000_000;
  const end =
    projectEndBeat !== undefined && Number.isFinite(projectEndBeat)
      ? Math.min(globalMax, Math.max(0, projectEndBeat))
      : globalMax;
  return Math.min(end, Math.max(0, beat));
}

export function clampMeterBar(bar: number, lengthBars?: number): number {
  if (!Number.isFinite(bar)) return 0;
  const rounded = Math.round(bar);
  const globalMax = 100_000;
  const end =
    lengthBars !== undefined && Number.isFinite(lengthBars)
      ? Math.min(globalMax, Math.max(0, Math.floor(lengthBars)))
      : globalMax;
  return Math.min(end, Math.max(0, rounded));
}

export function createTempoMapPointId(
  createId: () => string = () => crypto.randomUUID(),
): string | null {
  return createPrefixedId(TEMPO_MAP_POINT_ID_PREFIX, createId);
}

export function createMeterMapPointId(
  createId: () => string = () => crypto.randomUUID(),
): string | null {
  return createPrefixedId(METER_MAP_POINT_ID_PREFIX, createId);
}

function createPrefixedId(prefix: string, createId: () => string): string | null {
  let core: string;
  try {
    core = createId().trim();
  } catch {
    return null;
  }
  if (!core) return null;
  const maxCoreLength = MAX_TEMPO_METER_POINT_ID_LENGTH - prefix.length;
  if (core.length > maxCoreLength) {
    core = core.slice(0, maxCoreLength);
  }
  const id = `${prefix}${core}`;
  return idSchema.safeParse(id).success ? id : null;
}

export function createDefaultTempoMap(
  bpm: number,
  createId: () => string = () => crypto.randomUUID(),
): TempoMap {
  const id = createTempoMapPointId(createId) ?? `${TEMPO_MAP_POINT_ID_PREFIX}origin`;
  return [{ id, beat: 0, bpm: clampTempoBpm(bpm) }];
}

export function createDefaultMeterMap(
  timeSignature: TimeSignature,
  createId: () => string = () => crypto.randomUUID(),
): MeterMap {
  const id = createMeterMapPointId(createId) ?? `${METER_MAP_POINT_ID_PREFIX}origin`;
  return [
    {
      id,
      bar: 0,
      timeSignature: {
        beatsPerBar: timeSignature.beatsPerBar,
        beatUnit: timeSignature.beatUnit,
      },
    },
  ];
}

export function cloneTempoMap(map: TempoMap): TempoMap {
  return map.map((point) => ({ ...point }));
}

export function cloneMeterMap(map: MeterMap): MeterMap {
  return map.map((point) => ({
    ...point,
    timeSignature: { ...point.timeSignature },
  }));
}

export function normalizeTempoMap(map: TempoMap | undefined, fallbackBpm: number): TempoMap {
  if (!map || map.length === 0) return createDefaultTempoMap(fallbackBpm);
  const sorted = [...map]
    .filter((point) => Number.isFinite(point.beat) && Number.isFinite(point.bpm))
    .map((point) => ({
      id: point.id,
      beat: clampTempoBeat(point.beat),
      bpm: clampTempoBpm(point.bpm),
    }))
    .sort((left, right) => left.beat - right.beat);

  if (sorted.length === 0) return createDefaultTempoMap(fallbackBpm);

  const deduped: TempoMapPoint[] = [];
  for (const point of sorted) {
    const previous = deduped[deduped.length - 1];
    if (previous && beatsEqual(previous.beat, point.beat)) {
      deduped[deduped.length - 1] = point;
      continue;
    }
    deduped.push(point);
  }

  if (deduped[0]!.beat !== 0) {
    deduped.unshift({
      id: createTempoMapPointId() ?? `${TEMPO_MAP_POINT_ID_PREFIX}origin`,
      beat: 0,
      bpm: clampTempoBpm(fallbackBpm),
    });
  } else {
    deduped[0] = { ...deduped[0]!, beat: 0 };
  }

  return deduped.slice(0, MAX_TEMPO_MAP_POINTS);
}

export function normalizeMeterMap(
  map: MeterMap | undefined,
  fallback: TimeSignature,
): MeterMap {
  if (!map || map.length === 0) return createDefaultMeterMap(fallback);
  const sorted = [...map]
    .filter(
      (point) =>
        Number.isFinite(point.bar) &&
        Number.isFinite(point.timeSignature.beatsPerBar) &&
        Number.isFinite(point.timeSignature.beatUnit),
    )
    .map((point) => ({
      id: point.id,
      bar: clampMeterBar(point.bar),
      timeSignature: {
        beatsPerBar: Math.min(32, Math.max(1, Math.round(point.timeSignature.beatsPerBar))),
        beatUnit: Math.min(32, Math.max(1, Math.round(point.timeSignature.beatUnit))),
      },
    }))
    .sort((left, right) => left.bar - right.bar);

  if (sorted.length === 0) return createDefaultMeterMap(fallback);

  const deduped: MeterMapPoint[] = [];
  for (const point of sorted) {
    const previous = deduped[deduped.length - 1];
    if (previous && barsEqual(previous.bar, point.bar)) {
      deduped[deduped.length - 1] = point;
      continue;
    }
    deduped.push(point);
  }

  if (deduped[0]!.bar !== 0) {
    deduped.unshift({
      id: createMeterMapPointId() ?? `${METER_MAP_POINT_ID_PREFIX}origin`,
      bar: 0,
      timeSignature: { ...fallback },
    });
  } else {
    deduped[0] = { ...deduped[0]!, bar: 0 };
  }

  return deduped.slice(0, MAX_METER_MAP_POINTS);
}

function activeTempoIndexAtBeat(map: TempoMap, beat: number): number {
  const points = normalizeTempoMap(map, TEMPO_BPM_MIN);
  let index = 0;
  for (let i = 1; i < points.length; i += 1) {
    if (points[i]!.beat <= beat + TEMPO_METER_BEAT_EPSILON) {
      index = i;
    } else {
      break;
    }
  }
  return index;
}

function activeMeterIndexAtBar(map: MeterMap, bar: number): number {
  const points = normalizeMeterMap(map, { beatsPerBar: 4, beatUnit: 4 });
  const floored = Math.max(0, Math.floor(bar));
  let index = 0;
  for (let i = 1; i < points.length; i += 1) {
    if (points[i]!.bar <= floored) {
      index = i;
    } else {
      break;
    }
  }
  return index;
}

export function tempoAtBeat(map: TempoMap, beat: number): number {
  const points = normalizeTempoMap(map, TEMPO_BPM_MIN);
  return points[activeTempoIndexAtBeat(points, beat)]!.bpm;
}

export function meterAtBar(map: MeterMap, bar: number): TimeSignature {
  const points = normalizeMeterMap(map, { beatsPerBar: 4, beatUnit: 4 });
  return { ...points[activeMeterIndexAtBar(points, bar)]!.timeSignature };
}

/** Cumulative project beats at the start of `bar` (0-based). */
export function beatsAtBar(map: MeterMap, bar: number): number {
  const points = normalizeMeterMap(map, { beatsPerBar: 4, beatUnit: 4 });
  const target = Math.max(0, bar);
  if (target === 0) return 0;

  let beat = 0;
  for (let index = 0; index < points.length; index += 1) {
    const point = points[index]!;
    const nextBar = points[index + 1]?.bar ?? Number.POSITIVE_INFINITY;
    const segmentEnd = Math.min(target, nextBar);
    if (segmentEnd > point.bar) {
      beat += (segmentEnd - point.bar) * point.timeSignature.beatsPerBar;
    }
    if (segmentEnd >= target) break;
  }
  return beat;
}

/** Project length in beats for `lengthBars` bars under the meter map. */
export function projectLengthBeats(lengthBars: number, map: MeterMap): number {
  const bars = Number.isFinite(lengthBars) ? Math.max(0, lengthBars) : 0;
  return beatsAtBar(map, bars);
}

/**
 * Floor bar index containing `beat`, plus fractional progress through that bar.
 * Returns a continuous bar position (e.g. 3.5 = halfway through bar 3).
 */
export function barPositionAtBeat(map: MeterMap, beat: number): number {
  const points = normalizeMeterMap(map, { beatsPerBar: 4, beatUnit: 4 });
  const target = Math.max(0, beat);
  let cursorBeat = 0;
  let cursorBar = 0;

  for (let index = 0; index < points.length; index += 1) {
    const point = points[index]!;
    const bpb = point.timeSignature.beatsPerBar;
    const nextBar = points[index + 1]?.bar ?? Number.POSITIVE_INFINITY;
    const segmentBars = nextBar - point.bar;
    const segmentBeats = segmentBars * bpb;

    if (target <= cursorBeat + segmentBeats + TEMPO_METER_BEAT_EPSILON) {
      const offsetBeats = Math.max(0, target - cursorBeat);
      return cursorBar + offsetBeats / bpb;
    }

    cursorBeat += segmentBeats;
    cursorBar = nextBar;
  }

  const last = points[points.length - 1]!;
  const offsetBeats = Math.max(0, target - cursorBeat);
  return cursorBar + offsetBeats / last.timeSignature.beatsPerBar;
}

export function meterAtBeat(map: MeterMap, beat: number): TimeSignature {
  return meterAtBar(map, barPositionAtBeat(map, beat));
}

/** Wall-clock seconds from beat 0 to `beat` under step tempo changes. */
export function secondsFromOriginToBeat(map: TempoMap, beat: number): number {
  const points = normalizeTempoMap(map, TEMPO_BPM_MIN);
  const target = Math.max(0, beat);
  if (target === 0) return 0;

  let seconds = 0;
  for (let index = 0; index < points.length; index += 1) {
    const point = points[index]!;
    const nextBeat = points[index + 1]?.beat ?? Number.POSITIVE_INFINITY;
    const segmentEnd = Math.min(target, nextBeat);
    if (segmentEnd > point.beat) {
      seconds += ((segmentEnd - point.beat) * 60) / point.bpm;
    }
    if (segmentEnd >= target) break;
  }
  return seconds;
}

export function secondsBetweenBeats(
  map: TempoMap,
  fromBeat: number,
  toBeat: number,
): number {
  return secondsFromOriginToBeat(map, toBeat) - secondsFromOriginToBeat(map, fromBeat);
}

/** Inverse of secondsFromOriginToBeat. */
export function beatFromOriginSeconds(map: TempoMap, seconds: number): number {
  const points = normalizeTempoMap(map, TEMPO_BPM_MIN);
  const target = Math.max(0, seconds);
  if (target === 0) return 0;

  let elapsed = 0;
  for (let index = 0; index < points.length; index += 1) {
    const point = points[index]!;
    const nextBeat = points[index + 1]?.beat;
    const secondsPerBeat = 60 / point.bpm;

    if (nextBeat === undefined) {
      return point.beat + (target - elapsed) / secondsPerBeat;
    }

    const segmentSeconds = (nextBeat - point.beat) * secondsPerBeat;
    if (target <= elapsed + segmentSeconds + 1e-12) {
      return point.beat + (target - elapsed) / secondsPerBeat;
    }
    elapsed += segmentSeconds;
  }

  const last = points[points.length - 1]!;
  return last.beat + (target - elapsed) / (60 / last.bpm);
}

/** Beat reached after `elapsedSeconds` starting from `fromBeat`. */
export function beatAfterSeconds(
  map: TempoMap,
  fromBeat: number,
  elapsedSeconds: number,
): number {
  const originSeconds = secondsFromOriginToBeat(map, Math.max(0, fromBeat));
  return beatFromOriginSeconds(map, originSeconds + Math.max(0, elapsedSeconds));
}

export function timeSignaturesEqual(
  left: TimeSignature,
  right: TimeSignature,
): boolean {
  return left.beatsPerBar === right.beatsPerBar && left.beatUnit === right.beatUnit;
}

export function setOriginTempo(
  map: TempoMap,
  bpm: number,
): TempoMapMutationResult {
  const nextBpm = clampTempoBpm(bpm);
  if (!Number.isFinite(bpm)) {
    return { tempoMap: map, changed: false, reason: "invalid_input" };
  }
  const points = normalizeTempoMap(map, nextBpm);
  if (points[0]!.bpm === nextBpm) {
    return { tempoMap: points, changed: false };
  }
  const next = [{ ...points[0]!, bpm: nextBpm }, ...points.slice(1)];
  return { tempoMap: next, changed: true };
}

export function setOriginTimeSignature(
  map: MeterMap,
  timeSignature: TimeSignature,
): MeterMapMutationResult {
  const parsed = timeSignatureSchema.safeParse(timeSignature);
  if (!parsed.success) {
    return { meterMap: map, changed: false, reason: "invalid_input" };
  }
  const points = normalizeMeterMap(map, parsed.data);
  if (timeSignaturesEqual(points[0]!.timeSignature, parsed.data)) {
    return { meterMap: points, changed: false };
  }
  const next = [
    { ...points[0]!, timeSignature: { ...parsed.data } },
    ...points.slice(1),
  ];
  return { meterMap: next, changed: true };
}

export function upsertTempoMapPoint(
  map: TempoMap,
  input: { id?: string; beat: number; bpm: number },
  projectEndBeat?: number,
): TempoMapMutationResult {
  if (!Number.isFinite(input.beat) || !Number.isFinite(input.bpm)) {
    return { tempoMap: map, changed: false, reason: "invalid_input" };
  }
  const beat = clampTempoBeat(input.beat, projectEndBeat);
  const bpm = clampTempoBpm(input.bpm);
  let points = [...normalizeTempoMap(map, bpm)];

  const existingById = input.id
    ? points.findIndex((point) => point.id === input.id)
    : -1;

  if (existingById === 0 && !beatsEqual(beat, 0)) {
    return { tempoMap: map, changed: false, reason: "origin_locked" };
  }

  // Destination beat 0 always updates the origin; a move onto 0 removes the
  // non-origin source point so the edit is not duplicated.
  if (beatsEqual(beat, 0)) {
    if (existingById > 0) {
      points = points.filter((_, index) => index !== existingById);
    }
    return setOriginTempo(points, bpm);
  }

  const occupantIndex = points.findIndex(
    (point, index) => index !== existingById && beatsEqual(point.beat, beat),
  );

  if (existingById >= 0) {
    const current = points[existingById]!;
    if (occupantIndex >= 0) {
      points.splice(occupantIndex, 1);
      const refreshedIdIndex = points.findIndex((point) => point.id === current.id);
      if (refreshedIdIndex < 0) {
        return { tempoMap: map, changed: false, reason: "missing_point" };
      }
      points[refreshedIdIndex] = { ...current, beat, bpm };
    } else {
      points[existingById] = { ...current, beat, bpm };
    }
  } else if (occupantIndex >= 0) {
    points[occupantIndex] = { ...points[occupantIndex]!, bpm };
  } else {
    if (points.length >= MAX_TEMPO_MAP_POINTS) {
      return { tempoMap: map, changed: false, reason: "point_cap" };
    }
    const id =
      input.id && idSchema.safeParse(input.id).success
        ? input.id
        : createTempoMapPointId();
    if (!id) {
      return { tempoMap: map, changed: false, reason: "invalid_input" };
    }
    if (points.some((point) => point.id === id)) {
      return { tempoMap: map, changed: false, reason: "duplicate_id" };
    }
    points.push({ id, beat, bpm });
  }

  const normalized = normalizeTempoMap(points, points[0]!.bpm);
  const changed =
    normalized.length !== map.length ||
    normalized.some((point, index) => {
      const previous = map[index];
      return (
        !previous ||
        previous.id !== point.id ||
        previous.bpm !== point.bpm ||
        !beatsEqual(previous.beat, point.beat)
      );
    });
  return { tempoMap: normalized, changed };
}

export function deleteTempoMapPoint(
  map: TempoMap,
  pointId: string,
): TempoMapMutationResult {
  const points = normalizeTempoMap(map, TEMPO_BPM_MIN);
  const index = points.findIndex((point) => point.id === pointId);
  if (index < 0) {
    return { tempoMap: map, changed: false, reason: "missing_point" };
  }
  if (index === 0 || points[index]!.beat === 0) {
    return { tempoMap: map, changed: false, reason: "origin_locked" };
  }
  const next = points.filter((_, i) => i !== index);
  return { tempoMap: next, changed: true };
}

export function upsertMeterMapPoint(
  map: MeterMap,
  input: { id?: string; bar: number; timeSignature: TimeSignature },
  lengthBars?: number,
): MeterMapMutationResult {
  const parsed = timeSignatureSchema.safeParse(input.timeSignature);
  if (!parsed.success || !Number.isFinite(input.bar)) {
    return { meterMap: map, changed: false, reason: "invalid_input" };
  }
  const bar = clampMeterBar(input.bar, lengthBars);
  let points = [...normalizeMeterMap(map, parsed.data)];

  const existingById = input.id
    ? points.findIndex((point) => point.id === input.id)
    : -1;

  if (existingById === 0 && bar !== 0) {
    return { meterMap: map, changed: false, reason: "origin_locked" };
  }

  if (bar === 0) {
    if (existingById > 0) {
      points = points.filter((_, index) => index !== existingById);
    }
    return setOriginTimeSignature(points, parsed.data);
  }

  const occupantIndex = points.findIndex(
    (point, index) => index !== existingById && point.bar === bar,
  );

  if (existingById >= 0) {
    const current = points[existingById]!;
    if (occupantIndex >= 0) {
      points.splice(occupantIndex, 1);
      const refreshedIdIndex = points.findIndex((point) => point.id === current.id);
      if (refreshedIdIndex < 0) {
        return { meterMap: map, changed: false, reason: "missing_point" };
      }
      points[refreshedIdIndex] = {
        ...current,
        bar,
        timeSignature: { ...parsed.data },
      };
    } else {
      points[existingById] = {
        ...current,
        bar,
        timeSignature: { ...parsed.data },
      };
    }
  } else if (occupantIndex >= 0) {
    points[occupantIndex] = {
      ...points[occupantIndex]!,
      timeSignature: { ...parsed.data },
    };
  } else {
    if (points.length >= MAX_METER_MAP_POINTS) {
      return { meterMap: map, changed: false, reason: "point_cap" };
    }
    const id =
      input.id && idSchema.safeParse(input.id).success
        ? input.id
        : createMeterMapPointId();
    if (!id) {
      return { meterMap: map, changed: false, reason: "invalid_input" };
    }
    if (points.some((point) => point.id === id)) {
      return { meterMap: map, changed: false, reason: "duplicate_id" };
    }
    points.push({ id, bar, timeSignature: { ...parsed.data } });
  }

  const normalized = normalizeMeterMap(points, points[0]!.timeSignature);
  const changed =
    normalized.length !== map.length ||
    normalized.some((point, index) => {
      const previous = map[index];
      return (
        !previous ||
        previous.id !== point.id ||
        previous.bar !== point.bar ||
        !timeSignaturesEqual(previous.timeSignature, point.timeSignature)
      );
    });
  return { meterMap: normalized, changed };
}

export function deleteMeterMapPoint(
  map: MeterMap,
  pointId: string,
): MeterMapMutationResult {
  const points = normalizeMeterMap(map, { beatsPerBar: 4, beatUnit: 4 });
  const index = points.findIndex((point) => point.id === pointId);
  if (index < 0) {
    return { meterMap: map, changed: false, reason: "missing_point" };
  }
  if (index === 0 || points[index]!.bar === 0) {
    return { meterMap: map, changed: false, reason: "origin_locked" };
  }
  const next = points.filter((_, i) => i !== index);
  return { meterMap: next, changed: true };
}

/** Ensure Project.tempo / timeSignature mirror map origins. */
export function originTempoFromMap(map: TempoMap, fallback = 120): number {
  return normalizeTempoMap(map, fallback)[0]!.bpm;
}

export function originTimeSignatureFromMap(
  map: MeterMap,
  fallback: TimeSignature = { beatsPerBar: 4, beatUnit: 4 },
): TimeSignature {
  return { ...normalizeMeterMap(map, fallback)[0]!.timeSignature };
}
