import type { PluginSetting } from "@composer/engine";

/** How finely a setting is read from one end to the other. Enough to see every item of a menu. */
export const SETTING_STEPS = 200;
/** With no more than this, all are worth naming, even if they are numbers. */
const FEW = 24;
const LONG_MENU = 80;

/** A setting of a plugin, in the words that the plugin uses for it. */
export interface PluginControl {
  id: number;
  /** Differs from those of the plugin's other controls. */
  name: string;
  now: string;
  /** The same as the plugin's own number for it, from 0 to 1. */
  value: number;
  /** How it looks at `SETTING_STEPS` + 1 values from 0 to 1. */
  texts: readonly string[];
  /** All there is to choose, or null for a number with too many values to name. */
  options: readonly string[] | null;
  /** Adds the unit to a text of the plugin if that lacks one. */
  withUnit: (text: string, value: number) => string;
}

interface Quantity {
  amount: number;
  /** As it was written, in small letters. */
  shownUnit: string;
  /** In small letters. Empty if the text has none. */
  unit: string;
}

/** Units that come in several sizes, and what they are in the one that they are compared in. */
const SCALES: Record<string, [factor: number, unit: string]> = {
  k: [1000, "hz"],
  khz: [1000, "hz"],
  ms: [0.001, "s"],
  sec: [1, "s"],
};
const SECOND = "s";
const NUMBER = /^([+-]?(?:\d+\.?\d*|\.\d+))(?::1)?\s*([^\d\s/:]*)$/;

const plain = (text: string) =>
  text.trim().toLowerCase().replaceAll("−", "-").replace(/\s+/g, " ");

/** The numbers in a text like "-6 dB" or "70% (-9.3 dB)". None in "1/4" or "Low 24". */
function quantities(text: string): Quantity[] {
  const parts = plain(text).replace(/\)$/, "").split("(");
  const found = parts.map((part) => NUMBER.exec(part.trim()));
  if (!found[0]) return [];
  return found.flatMap((match) => {
    if (!match) return [];
    const [factor, unit] = SCALES[match[2]!] ?? [1, match[2]!];
    return [{ amount: Number(match[1]) * factor, shownUnit: match[2]!, unit }];
  });
}

/**
 * Where a time goes on in seconds after milliseconds, as from "999" to "1.00", though the plugin
 * doesn't say so. -1 if it doesn't.
 */
function firstSecond(texts: readonly string[]): number {
  const amounts = texts.map(Number);
  return amounts.findIndex((amount, index) => {
    const before = amounts[index - 1] ?? 0;
    return before >= 100 && amount > 0 && before >= 90 * amount;
  });
}

function unitAdder(units: string, texts: readonly string[]): PluginControl["withUnit"] {
  const isTime = units === "ms" || units === "s";
  const seconds = isTime ? firstSecond(texts) : -1;
  return (text, value) => {
    const isBareNumber = text !== "" && Number.isFinite(Number(text));
    if (!isBareNumber || units === "") return text;
    if (seconds === -1) return `${text} ${units}`;
    const step = value * SETTING_STEPS;
    const isInSeconds = step >= seconds || (step > seconds - 1 && Number(text) < 100);
    return `${text} ${isInSeconds ? "s" : "ms"}`;
  };
}

/** Null for a setting that looks the same wherever it is, so that nobody could tell what it does. */
function toControl(setting: PluginSetting, pluginTexts: readonly string[]): PluginControl | null {
  const trimmed = pluginTexts.map((text) => text.trim());
  const withUnit = unitAdder(setting.units.trim(), trimmed);
  const texts = trimmed.map((text, step) => withUnit(text, step / SETTING_STEPS));
  // Some plugins read past the end of their own menu.
  const options = [...new Set(texts)].filter((text) => text !== "" && !text.includes("\uFFFD"));
  if (options.length < 2 || setting.name.trim() === "") return null;
  const numbers = texts.filter((text) => quantities(text).length > 0).length;
  return {
    id: setting.id,
    name: setting.name.trim(),
    now: withUnit(setting.text.trim(), setting.value),
    value: setting.value,
    texts,
    options: options.length <= FEW || numbers < texts.length / 2 ? options : null,
    withUnit,
  };
}

/** `texts` has those of each setting, from one end to the other. */
export function toControls(
  settings: readonly PluginSetting[],
  texts: readonly (readonly string[])[],
): PluginControl[] {
  const taken = new Set<string>();
  return settings.flatMap((setting, index) => {
    const control = toControl(setting, texts[index]!);
    if (!control) return [];
    let { name } = control;
    for (let count = 2; taken.has(plain(name)); count += 1) name = `${control.name} #${count}`;
    taken.add(plain(name));
    return [{ ...control, name }];
  });
}

export function findControl(
  controls: readonly PluginControl[],
  name: string,
): PluginControl | undefined {
  return controls.find((control) => plain(control.name) === plain(name));
}

/** One line for each control, with what it is set to and what else it can be. */
export function describeControls(controls: readonly PluginControl[]): string {
  const menus = new Map<string, string>();
  return controls
    .map(({ name, now, texts, options }) => {
      const choices = options
        ? options.join(", ")
        : `${texts[0]} to ${texts.at(-1)}, halfway ${texts[SETTING_STEPS / 2]}`;
      // Synths often have the same long menu many times.
      const owner = menus.get(choices);
      if (!owner && choices.length > LONG_MENU) menus.set(choices, name);
      return `${name} | ${now} | ${owner ? `the same as ${owner}` : choices}`;
    })
    .join("\n");
}

type Found =
  | { step: number; isExact: boolean }
  /** Why no text is what was asked for. */
  | { problem: string };

/** The middle of the steps from `first` on that `matches`. */
function middle(first: number, count: number, matches: (step: number) => boolean): number {
  let last = first;
  while (last + 1 < count && matches(last + 1)) last += 1;
  return Math.floor((first + last) / 2);
}

/**
 * What to set a control to if it simply shows its value, from 0 to 1. The plugin may round that,
 * so its texts can't tell values apart that are close. Null if it shows something else.
 */
export function valueShownAsIs(wanted: string, texts: readonly string[]): number | null {
  const isAsIs = texts.every((text, step) => text !== "" && Math.abs(Number(text) - step / SETTING_STEPS) < 0.006);
  const [goal] = quantities(wanted);
  if (!isAsIs || !goal || !["", "%"].includes(goal.unit)) return null;
  const value = goal.unit === "%" ? goal.amount / 100 : goal.amount;
  return value >= 0 && value <= 1 ? value : null;
}

/**
 * Which of the texts is what someone asks for, or the closest if that is a number. `from` and `to`
 * say which part of the setting they are from.
 */
export function findText(wanted: string, texts: readonly string[], from = 0, to = 1): Found {
  const isWanted = (step: number) => plain(texts[step]!) === plain(wanted);
  const exact = texts.findIndex((_, step) => isWanted(step));
  if (exact !== -1) return { step: middle(exact, texts.length, isWanted), isExact: true };

  let [goal] = quantities(wanted);
  if (!goal) return { problem: "it has no such choice" };
  const shown = texts.map(quantities);
  if (goal.unit === "") {
    const units = new Set(shown.flatMap(([first]) => (first && first.amount !== 0 ? [first.shownUnit] : [])));
    const [unit, other] = units;
    if (unit && other) return { problem: `say whether that is ${unit} or ${other}` };
    if (unit && units.size === 1) goal = quantities(`${wanted} ${unit}`)[0] ?? goal;
  }
  const amounts = shown.map(
    (found) =>
      (found.find(({ unit }) => unit === goal.unit) ??
        found.find(({ unit }) => unit === "" || goal.unit === ""))?.amount,
  );
  const known = amounts.filter((amount) => amount !== undefined);
  if (known.length === 0) {
    return { problem: goal.unit === SECOND ? "it isn't a time" : "it isn't in that unit" };
  }
  const [least, most] = [Math.min(...known), Math.max(...known)];
  const margin = (most - least) / SETTING_STEPS;
  // Closer up, all may be rounded to one number that isn't quite the one that was asked for.
  const isWhole = from === 0 && to === 1;
  if (isWhole && (goal.amount < least - margin || goal.amount > most + margin)) {
    return { problem: "that is out of its range" };
  }
  const distance = (step: number) => Math.abs((amounts[step] ?? Infinity) - goal.amount);
  const closest = Math.min(...amounts.map((_, step) => distance(step)));
  const isClosest = (step: number) => distance(step) === closest;
  const first = amounts.findIndex((_, step) => isClosest(step));
  // The lowest and the highest number are all the way at the end.
  if (from === 0 && isClosest(0) && !isClosest(texts.length - 1)) return { step: 0, isExact: false };
  if (to === 1 && isClosest(texts.length - 1)) return { step: texts.length - 1, isExact: false };
  return { step: middle(first, texts.length, isClosest), isExact: false };
}
