import {
  recipeShapeSchema,
  type Recipe,
  type RecipeBlock,
  type RecipeKnob,
  type RecipeSignal,
} from "./recipes";

/** The order matches Block in packages/effects/src/recipe.h. */
const BLOCK_CODES = [
  "input",
  "knob",
  "number",
  "add",
  "multiply",
  "mix",
  "range",
  "beats",
  "gain",
  "lfo",
  "noise",
  "lowpass",
  "highpass",
  "bandpass",
  "saturate",
  "crush",
  "hold",
  "follow",
  "read",
  "write",
  "reverb",
  "pitch",
  "swap",
  "width",
  "pan",
] as const satisfies readonly ("input" | "knob" | "number" | RecipeBlock["block"])[];

/** The order matches Shape in packages/effects/src/recipe.cpp. */
const LFO_SHAPES = ["sine", "triangle", "ramp", "square", "drift"] as const;

// These limits are in recipe.h too.
const MAX_ROWS = 128;
const MAX_LINES = 4;
const MAX_NUMBER = 1e6;
/** A knob that turns less than this far, or a frequency below this, is zero to some of what plays it. */
const SMALLEST_TURN = 1e-6;
const LOWEST_HZ = 0.001;
/** The blocks that are the most work. */
const MOST_OF: Partial<Record<RecipeBlock["block"], number>> = { saturate: 4, reverb: 3, pitch: 3 };

/** What goes into a block, and the numbers in it that never change. */
function partsOf(
  block: RecipeBlock,
  lineOf: (name: string) => number,
  noiseNumber: number,
): { signals: readonly RecipeSignal[]; fixed?: readonly number[] } {
  switch (block.block) {
    case "add":
    case "multiply":
      return { signals: [block.a, block.b] };
    case "mix":
      return { signals: [block.a, block.b, block.amount] };
    case "range":
      return { signals: [block.in], fixed: [block.times, block.plus, block.low, block.high] };
    case "gain":
      return { signals: [block.in, block.db] };
    case "lfo": {
      const isPerBeat = block.per === "beat";
      return {
        signals: [block.rate],
        fixed: [LFO_SHAPES.indexOf(block.shape), block.spread ?? 0, isPerBeat ? 1 : 0],
      };
    }
    case "noise":
      return { signals: [], fixed: [noiseNumber] };
    case "lowpass":
    case "highpass":
    case "bandpass":
      return { signals: [block.in, block.hz], fixed: [block.peak ?? 0] };
    case "saturate":
      return { signals: [block.in, block.drive], fixed: [block.lean ?? 0] };
    case "crush":
      return { signals: [block.in, block.bits] };
    case "hold":
      return { signals: [block.in, block.hz] };
    case "follow":
      return { signals: [block.in], fixed: [block.attack, block.release] };
    case "read":
      return { signals: [block.seconds], fixed: [lineOf(block.line)] };
    case "write":
      return { signals: [block.in], fixed: [lineOf(block.line)] };
    case "reverb":
      return { signals: [block.in, block.keep], fixed: [block.size, block.bright] };
    case "pitch":
      return { signals: [block.in], fixed: [block.times] };
    case "width":
      return { signals: [block.in, block.amount] };
    case "pan":
      return { signals: [block.in, block.place] };
    case "beats":
    case "swap":
      return { signals: [block.in] };
  }
}

function checkKnob({ name, min, max, value, unit, choices }: RecipeKnob): void {
  const isInside = (number: number) => number >= min && number <= max;
  if (min >= max) throw new Error(`The knob “${name}” needs a max above its min`);
  if (max - min < SMALLEST_TURN) throw new Error(`The min and max of “${name}” are too close together`);
  if (unit === "Hz" && min < LOWEST_HZ) {
    throw new Error(`The knob “${name}” has to start above 0 Hz, at ${LOWEST_HZ} or more`);
  }
  if (!isInside(value)) throw new Error(`The knob “${name}” starts outside its range`);
  if (!choices) return;
  const isRising = choices.every((choice, index) => index === 0 || choice > choices[index - 1]!);
  if (!isRising || !choices.every(isInside) || !choices.includes(value)) {
    throw new Error(`The choices of “${name}” have to rise, stay in its range and include its value`);
  }
}

function checkLines(blocks: readonly RecipeBlock[]): string[] {
  const written = blocks.flatMap((block) => (block.block === "write" ? [block.line] : []));
  if (new Set(written).size < written.length) throw new Error("Only one block can write to each line");
  if (written.length > MAX_LINES) throw new Error(`A recipe has at most ${MAX_LINES} lines`);
  for (const block of blocks) {
    if (block.block === "read" && !written.includes(block.line)) {
      throw new Error(`No block writes to the line “${block.line}”`);
    }
  }
  return written;
}

/** How a knob's own value becomes what the input gets: a straight line, maybe as a power of two. */
function reachOf(knob: RecipeKnob, { from, to, curve }: Exclude<RecipeSignal, number | string>): number[] {
  if (from === undefined && to === undefined) return [0, 1, 0];
  const [start, end] = [from ?? knob.min, to ?? knob.max];
  const isEven = curve === "even";
  if (isEven && (start <= 0 || end <= 0)) {
    throw new Error(`An even curve of “${knob.name}” has to stay above 0`);
  }
  const [first, last] = isEven ? [Math.log2(start), Math.log2(end)] : [start, end];
  const slope = (last - first) / (knob.max - knob.min);
  const reach = [first - slope * knob.min, slope, isEven ? 1 : 0];
  if (reach.some((number) => Math.abs(number) > MAX_NUMBER)) {
    throw new Error(`The knob “${knob.name}” has too small a range for how far it moves its input`);
  }
  return reach;
}

function compile({ knobs, blocks, output, level }: Recipe): Float32Array {
  knobs.forEach(checkKnob);
  if (new Set(knobs.map(({ id }) => id)).size < knobs.length) throw new Error("Two knobs have the same id");
  for (const [kind, most] of Object.entries(MOST_OF)) {
    const count = blocks.filter(({ block }) => block === kind).length;
    if (count > most) throw new Error(`A recipe has at most ${most} blocks of the kind “${kind}”`);
  }
  const lines = checkLines(blocks);

  const rows: number[][] = [];
  const addRow = (kind: (typeof BLOCK_CODES)[number], inputs: readonly number[], fixed: readonly number[] = []) => {
    const filled = (values: readonly number[], length: number) =>
      Array.from({ length }, (_, index) => values[index] ?? 0);
    rows.push([BLOCK_CODES.indexOf(kind), ...filled(inputs, 3), ...filled(fixed, 4)]);
    return rows.length - 1;
  };
  const named = new Map([["in", addRow("input", [])]]);
  /** A number or a knob that several blocks use is there once. */
  const shared = new Map<string, number>();
  const share = (key: string, add: () => number) => {
    const row = shared.get(key) ?? add();
    shared.set(key, row);
    return row;
  };
  const rowOf = (signal: RecipeSignal): number => {
    if (typeof signal === "number") return share(String(signal), () => addRow("number", [], [signal]));
    if (typeof signal === "string") {
      const row = named.get(signal);
      if (row === undefined) throw new Error(`No earlier block is called “${signal}”`);
      return row;
    }
    const index = knobs.findIndex(({ id }) => id === signal.knob);
    const knob = knobs[index];
    if (!knob) throw new Error(`No knob has the id “${signal.knob}”`);
    const fixed = [index, ...reachOf(knob, signal)];
    return share(fixed.join(), () => addRow("knob", [], fixed));
  };

  let noises = 0;
  for (const block of blocks) {
    if (named.has(block.id)) throw new Error(`Two blocks are called “${block.id}”`);
    if (block.block === "noise") noises += 1;
    const { signals, fixed } = partsOf(block, (name) => lines.indexOf(name), noises);
    named.set(block.id, addRow(block.block, signals.map(rowOf), fixed));
  }
  const heard = addRow("multiply", [rowOf(output), rowOf(level)]);
  if (rows.length > MAX_ROWS) throw new Error("The recipe has too many blocks, numbers and knobs");
  return Float32Array.from([rows.length, heard, ...rows.flat()]);
}

/** What the engines play. Throws an error that says what is wrong with a recipe that makes no sense. */
export function compileRecipe(recipe: Recipe): Float32Array {
  return compile(recipeShapeSchema.parse(recipe));
}

/** A recipe that the engines can play. */
export const recipeSchema = recipeShapeSchema.superRefine((recipe, context) => {
  try {
    compile(recipe);
  } catch (error) {
    context.addIssue({ code: "custom", message: error instanceof Error ? error.message : String(error) });
  }
});
