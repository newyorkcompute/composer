import { pluginStateBytes } from "./plugins";

/**
 * What makes Kickstart 2 duck. It has no setting for this that a host can turn, only a button in
 * its window, so it has to be changed in the state that it saves. The order is Kickstart's own.
 */
export const KICKSTART_TRIGGERS = [
  "Sync to the tempo",
  "MIDI notes plus looping",
  "MIDI notes only",
  "Sidechain audio plus looping",
  "Sidechain audio only",
] as const;

const LENGTHS = ["1/8", "1/4", "1/2", "1/1"];
/** In its window they go down each column. */
const CURVES = Array.from({ length: 16 }, (_, curve) => `${curve % 2 ? "Bottom" : "Top"} row ${Math.floor(curve / 2) + 1}`);

/**
 * Names for what Kickstart only shows as a number. It rounds that to two places, and takes the
 * choice before when it gets the number back.
 */
const choice = (choices: readonly string[]) => (text: string) =>
  choices[Math.min(choices.length - 1, Math.floor(Number(text) * choices.length + 0.1))]!;

/** By the name of the setting. */
export const KICKSTART_CHOICES = new Map([
  ["Loop Length", choice(LENGTHS)],
  ["Used Wave", choice(CURVES)],
]);

/** Kickstart writes this, then its values, compressed, and then a part of a fixed length. */
const HEAD = [...new TextEncoder().encode("#zip#"), 0];
const TAIL_BYTES = 60;
/** The engine puts the length of the plugin's sound in front of it. */
const LENGTH_BYTES = 4;
/** The value's name, the kind of thing it is, and that a whole number of 4 bytes follows. */
const TRIGGER = [...new TextEncoder().encode("speedType\0value\0"), 1, 5, 1];

interface OpenState {
  values: Uint8Array<ArrayBuffer>;
  /** Where the trigger is in them. */
  triggerAt: number;
  tail: Uint8Array;
  /** What the plugin saved for its window. */
  controls: Uint8Array;
}

async function convert(bytes: Uint8Array<ArrayBuffer>, stream: CompressionStream | DecompressionStream) {
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());
}

function find(bytes: Uint8Array, wanted: readonly number[]): number {
  return bytes.findIndex((_, start) => wanted.every((byte, index) => bytes[start + index] === byte));
}

/** Null if it isn't as this version of Kickstart saves it. */
async function open(state: string): Promise<OpenState | null> {
  const bytes = Uint8Array.from(pluginStateBytes(state));
  if (bytes.length < LENGTH_BYTES) return null;
  const end = LENGTH_BYTES + new DataView(bytes.buffer).getUint32(0, true);
  const sound = bytes.subarray(LENGTH_BYTES, end);
  if (end > bytes.length || find(sound, HEAD) !== 0 || sound.length <= HEAD.length + TAIL_BYTES) return null;
  try {
    const values = await convert(sound.slice(HEAD.length, -TAIL_BYTES), new DecompressionStream("deflate"));
    const at = find(values, TRIGGER);
    const triggerAt = at + TRIGGER.length;
    if (at === -1 || triggerAt + 4 > values.length) return null;
    return { values, triggerAt, tail: sound.slice(-TAIL_BYTES), controls: bytes.slice(end) };
  } catch {
    return null;
  }
}

/** Which of the triggers a saved Kickstart has. Null if that can't be told. */
export async function kickstartTrigger(state: string): Promise<number | null> {
  const opened = await open(state);
  if (!opened) return null;
  const trigger = new DataView(opened.values.buffer).getInt32(opened.triggerAt, true);
  return trigger in KICKSTART_TRIGGERS ? trigger : null;
}

export async function withKickstartTrigger(state: string, trigger: number): Promise<string> {
  const opened = await open(state);
  if (!opened) throw new Error("its trigger can't be changed from here");
  const { values, triggerAt, tail, controls } = opened;
  new DataView(values.buffer).setInt32(triggerAt, trigger, true);
  const packed = await convert(values, new CompressionStream("deflate"));
  const sound = [...HEAD, ...packed, ...tail];
  const length = new Uint8Array(LENGTH_BYTES);
  new DataView(length.buffer).setUint32(0, sound.length, true);
  return btoa(Array.from([...length, ...sound, ...controls], (byte) => String.fromCharCode(byte)).join(""));
}
