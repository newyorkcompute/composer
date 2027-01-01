import { isOctaveKnob, recipeKnobValue } from "@composer/song/recipe-knobs";
import type { Recipe } from "@composer/song/recipes";
import {
  TRACK_INSERT_PARAM_SPECS,
  type OwnInsert,
  type OwnInsertType,
  type TrackInsertOf,
  type TrackInsertParams,
  type TrackInsertParamSpec,
  type TrackInsertType,
} from "@composer/song/track-inserts";
import { cutQ, HIGH_CUT_OPEN_HZ, LOW_CUT_OPEN_HZ, RESONANCE_FADE_OCTAVES } from "./filter-cuts";

/** How one audio setting of a device follows the settings that people see. */
export interface ControlRule<T extends OwnInsertType> {
  /** The device settings it depends on. For a described effect, the ids of its knobs. */
  follows: readonly string[];
  value(insert: TrackInsertOf<T>): number;
  /** The shape it moves in while its settings follow a straight line on their lanes. */
  curve: "linear" | "exponential";
  /** Values of those settings at which that shape changes. */
  bends?: Partial<Record<string, number>>;
}

/** For a control that is one of the device's settings, as it is. */
export function settingRule<T extends TrackInsertType>(
  type: T,
  name: keyof TrackInsertParams<T> & string,
): ControlRule<T> {
  const specs: readonly TrackInsertParamSpec[] = TRACK_INSERT_PARAM_SPECS[type];
  const isFrequency = specs.some((spec) => spec.name === name && spec.unit === "Hz");
  return {
    follows: [name],
    value: (insert) => (insert as TrackInsertParams<T>)[name],
    curve: isFrequency ? "exponential" : "linear",
  };
}

const RESONANCE_FADE = 2 ** RESONANCE_FADE_OCTAVES;

const cutRules = (name: "lowCutHz" | "highCutHz", openHz: number, fullResonanceHz: number) => ({
  frequency: settingRule("filter", name),
  q: {
    follows: [name, "resonanceDb"],
    value: (insert) => cutQ(insert[name], openHz, insert.resonanceDb),
    curve: "linear",
    bends: { [name]: fullResonanceHz },
  } satisfies ControlRule<"filter">,
});

export const FILTER_RULES = {
  lowCut: cutRules("lowCutHz", LOW_CUT_OPEN_HZ, LOW_CUT_OPEN_HZ * RESONANCE_FADE),
  highCut: cutRules("highCutHz", HIGH_CUT_OPEN_HZ, HIGH_CUT_OPEN_HZ / RESONANCE_FADE),
};

/** One for each knob of a described effect, in their order. */
export const recipeRules = ({ knobs }: Recipe): ControlRule<"recipe">[] =>
  knobs.map((knob) => ({
    follows: [knob.id],
    value: (insert) => recipeKnobValue(insert, knob),
    curve: isOctaveKnob(knob) ? "exponential" : "linear",
  }));

/** All that the native engine needs to know of a device, in the order in which it reads them. */
export function nativeControlRules(insert: OwnInsert): readonly ControlRule<OwnInsertType>[] {
  const { type } = insert;
  if (type === "recipe") return recipeRules(insert.recipe) as readonly ControlRule<OwnInsertType>[];
  if (type === "filter") {
    const { lowCut, highCut } = FILTER_RULES;
    const rules: readonly ControlRule<"filter">[] = [lowCut.frequency, lowCut.q, highCut.frequency, highCut.q];
    return rules as readonly ControlRule<OwnInsertType>[];
  }
  return TRACK_INSERT_PARAM_SPECS[type].map(({ name }) => settingRule(type, name as never));
}
