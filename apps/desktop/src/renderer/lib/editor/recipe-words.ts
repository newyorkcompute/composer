import type { Recipe, RecipeBlock, RecipeSignal } from "@composer/song/recipes";

const KINDS: Record<RecipeBlock["block"], string> = {
  add: "Add",
  multiply: "Multiply",
  mix: "Mix",
  range: "Range",
  beats: "Beats to seconds",
  gain: "Volume",
  lfo: "Movement",
  noise: "Noise",
  lowpass: "Low-pass filter",
  highpass: "High-pass filter",
  bandpass: "Band-pass filter",
  saturate: "Saturation",
  crush: "Bit crusher",
  hold: "Lower sample rate",
  follow: "Loudness follower",
  read: "Echo, out",
  write: "Echo, in",
  reverb: "Reverb",
  pitch: "Pitch shift",
  swap: "Swap left and right",
  width: "Stereo width",
  pan: "Pan",
};

const LIST = new Intl.ListFormat("en");

/** "slowWobble" becomes "slow wobble". */
const spaced = (id: string) => id.replace(/([a-z])([A-Z0-9])/g, "$1 $2").toLowerCase();

function signalWords(signal: RecipeSignal | undefined, recipe: Recipe): string | null {
  if (signal === undefined || typeof signal === "number") return null;
  if (signal === "in") return "the track";
  if (typeof signal === "string") return spaced(signal);
  const { knob } = signal;
  return `the ${recipe.knobs.find(({ id }) => id === knob)?.name ?? knob} knob`;
}

/** The blocks of a described effect in the order in which they play, and what goes into each. */
export function recipeWords(recipe: Recipe): { id: string; kind: string; from: string }[] {
  return recipe.blocks.map((block) => {
    const { id, block: kind, ...inputs } = block;
    const signals = Object.entries(inputs).filter(([name]) => !["line", "shape", "per"].includes(name));
    const line = "line" in block ? `the ${spaced(block.line)} line` : null;
    const words = [
      ...(line && kind === "read" ? [line] : []),
      ...signals.flatMap(([, input]) => signalWords(input, recipe) ?? []),
    ];
    const from = words.length > 0 ? `from ${LIST.format([...new Set(words)])}` : "on its own";
    return { id, kind: KINDS[kind], from: `${spaced(id)}, ${from}${line && kind === "write" ? ` into ${line}` : ""}` };
  });
}
