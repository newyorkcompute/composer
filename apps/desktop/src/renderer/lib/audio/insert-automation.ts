import {
  AUTOMATION_BEAT_EPSILON,
  AUTOMATION_SCHEDULE_PARITY_TOLERANCE,
  evaluateAutomationAtBeat,
  getAutomationLane,
  type TrackAutomation,
  type TrackAutomationLane,
  type TrackAutomationSchedule,
  type TrackAutomationSchedulePoint,
} from "@composer/song/track-automation";
import {
  automationValueToHeight,
  insertAutomationTarget,
} from "@composer/song/automation-targets";
import { recipeKnobAt, recipeKnobPosition, recipeKnobValue } from "@composer/song/recipe-knobs";
import type { OwnInsert, OwnInsertType, RecipeInsert, TrackInsert, TrackInserts } from "@composer/song/track-inserts";
import type { ControlRule } from "./device-controls";
import { recipeTailSeconds } from "./recipe-tail";

/** The stretch of the song that a set of curves is scheduled for. */
export interface AutomationWindow {
  windowStartBeat: number;
  windowEndBeat: number;
  secondsPerBeat: number;
  audioStartTime: number;
}

/** A curve that moves one of a device's settings. */
interface InsertCurve {
  name: string;
  baseValue: number;
  lane: TrackAutomationLane;
}

const settingNames = (insert: TrackInsert): string[] =>
  insert.type === "recipe" ? insert.recipe.knobs.map(({ id }) => id) : Object.keys(insert);

/** A setting as its curve has it. */
function settingOf(insert: TrackInsert, name: string): number {
  if (insert.type !== "recipe") return Number((insert as unknown as Record<string, unknown>)[name]);
  const knob = insert.recipe.knobs.find(({ id }) => id === name)!;
  return recipeKnobPosition(knob, recipeKnobValue(insert, knob));
}

/** The device with some settings as their curves have them. */
function withSettings<T extends TrackInsert>(insert: T, settings: Record<string, number>): T {
  if (insert.type !== "recipe") return { ...insert, ...settings };
  const turned = insert.recipe.knobs.flatMap((knob) =>
    Object.hasOwn(settings, knob.id) ? [[knob.id, recipeKnobAt(knob, settings[knob.id]!)]] : [],
  );
  return { ...insert, values: { ...insert.values, ...Object.fromEntries(turned) } };
}

function insertCurves(
  insert: TrackInsert,
  names: readonly string[],
  automation: TrackAutomation,
): InsertCurve[] {
  return names.flatMap((name) => {
    const target = insertAutomationTarget(insert, name);
    const lane = target ? getAutomationLane(automation, target) : undefined;
    if (!lane?.enabled || lane.points.length === 0) return [];
    return [{ name, lane, baseValue: settingOf(insert, name) }];
  });
}

/** The beats where a curve passes a value on its way between two points. */
function crossings({ lane }: InsertCurve, value: number): number[] {
  const height = (at: number) => automationValueToHeight(lane.target, at);
  return lane.points.slice(1).flatMap((right, index) => {
    const left = lane.points[index]!;
    const rise = height(right.value) - height(left.value);
    const fraction = (height(value) - height(left.value)) / rise;
    return fraction > 0 && fraction < 1
      ? [left.beat + fraction * (right.beat - left.beat)]
      : [];
  });
}

/** How one of a device's audio settings moves in the window. Null when no curve moves it. */
export function buildControlSchedule(
  control: ControlRule<OwnInsertType>,
  insert: OwnInsert,
  automation: TrackAutomation,
  { windowStartBeat, windowEndBeat, secondsPerBeat }: Omit<AutomationWindow, "audioStartTime">,
): TrackAutomationSchedule | null {
  const curves = insertCurves(insert, control.follows, automation);
  if (curves.length === 0) return null;

  const valueWith = (settingAt: (curve: InsertCurve) => number) =>
    control.value(
      withSettings(insert, Object.fromEntries(curves.map((curve) => [curve.name, settingAt(curve)]))),
    );
  const settingAt = ({ lane, baseValue }: InsertCurve, beat: number) =>
    evaluateAutomationAtBeat({ lane, baseValue, beat });
  /** A curve jumps from the setting's own value to its first point. */
  const settingBefore = (curve: InsertCurve, beat: number) =>
    Math.abs(curve.lane.points[0]!.beat - beat) <= AUTOMATION_BEAT_EPSILON
      ? curve.baseValue
      : settingAt(curve, beat);

  const bends = control.bends ?? {};
  const beats = curves.flatMap((curve) => [
    ...curve.lane.points.map(({ beat }) => beat),
    ...(curve.name in bends ? crossings(curve, bends[curve.name]!) : []),
  ]);
  const knots = [...new Set([...beats, windowEndBeat])]
    .filter((beat) => beat > windowStartBeat && beat <= windowEndBeat)
    .sort((left, right) => left - right);

  const points = knots.flatMap((beat): TrackAutomationSchedulePoint[] => {
    const timeSeconds = (beat - windowStartBeat) * secondsPerBeat;
    const arriving = valueWith((curve) => settingBefore(curve, beat));
    const value = valueWith((curve) => settingAt(curve, beat));
    const ramp = { timeSeconds, value: arriving, method: control.curve };
    return Math.abs(value - arriving) <= AUTOMATION_SCHEDULE_PARITY_TOLERANCE
      ? [ramp]
      : [ramp, { timeSeconds, value, method: "set" }];
  });
  return {
    initial: {
      timeSeconds: 0,
      value: valueWith((curve) => settingAt(curve, windowStartBeat)),
    },
    points,
  };
}

/**
 * How many times a device has moved back and forth between the start of the song and the start
 * of the window. With it, the song sounds the same wherever playback starts, and in an export.
 */
export function turnsBefore(
  rate: ControlRule<OwnInsertType>,
  insert: OwnInsert,
  automation: TrackAutomation,
  window: AutomationWindow,
): number {
  const { windowStartBeat, secondsPerBeat } = window;
  const passed = { ...window, windowStartBeat: 0, windowEndBeat: windowStartBeat };
  const schedule = buildControlSchedule(rate, insert, automation, passed);
  if (!schedule) return rate.value(insert) * windowStartBeat * secondsPerBeat;
  let turns = 0;
  let from = schedule.initial;
  for (const point of schedule.points) {
    const growth = Math.log(point.value / from.value);
    // The average along an exponential ramp.
    const average = Math.abs(growth) < 1e-6 ? point.value : (point.value - from.value) / growth;
    turns += average * (point.timeSeconds - from.timeSeconds);
    from = point;
  }
  return turns;
}

/** The rest of a window, from a moment inside it. */
export function windowFrom(window: AutomationWindow, audioTime: number): AutomationWindow {
  const audioStartTime = Math.max(audioTime, window.audioStartTime);
  const passedBeats = (audioStartTime - window.audioStartTime) / window.secondsPerBeat;
  return { ...window, audioStartTime, windowStartBeat: window.windowStartBeat + passedBeats };
}

/**
 * A described effect with each knob at the end of its curve where it rings the longest. A knob can
 * also make it ring shorter, and one can keep another from being heard. So this starts with all of
 * them where they are, up and down, and then tries the other end of each.
 */
function atItsLongest(insert: RecipeInsert, curves: readonly InsertCurve[], secondsPerBeat: number): RecipeInsert {
  const tailOf = (one: RecipeInsert) => recipeTailSeconds(one, secondsPerBeat);
  const longestOf = (first: RecipeInsert, others: readonly RecipeInsert[]) =>
    others.reduce((longest, other) => (tailOf(other) > tailOf(longest) ? other : longest), first);
  const ends = curves.map(({ name, lane }) => {
    const heights = lane.points.map(({ value }) => value);
    return { name, low: Math.min(...heights), high: Math.max(...heights) };
  });
  const allAt = (end: "low" | "high") =>
    withSettings(insert, Object.fromEntries(ends.map((curve) => [curve.name, curve[end]])));
  const searchFrom = (start: RecipeInsert) =>
    ends.reduce(
      (known, { name, low, high }) =>
        longestOf(known, [low, high].map((height) => withSettings(known, { [name]: height }))),
      start,
    );
  return longestOf(searchFrom(insert), [allAt("high"), allAt("low")].map(searchFrom));
}

/** Each device with its settings where its curves make it ring on the longest. */
export function insertsAtTheirPeak(
  inserts: TrackInserts,
  automation: TrackAutomation,
  secondsPerBeat: number,
): TrackInserts {
  return inserts.map((insert) => {
    const curves = insertCurves(insert, settingNames(insert), automation);
    if (insert.type === "recipe") return atItsLongest(insert, curves, secondsPerBeat);
    return withSettings(
      insert,
      Object.fromEntries(
        curves.map(({ name, baseValue, lane }) => [
          name,
          Math.max(baseValue, ...lane.points.map(({ value }) => value)),
        ]),
      ),
    );
  });
}
