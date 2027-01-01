import * as Tone from "tone";
import type { EffectType } from "@composer/effects/effect-voices";
import effectsWasm from "@composer/effects/effects.wasm?url&inline";
import {
  TRACK_INSERT_PARAM_SPECS,
  type TrackInsertOf,
  type TrackInsertParams,
  type TrackInsertParamSpec,
  type TrackInsertType,
} from "@composer/song/track-inserts";
import effectWorkletUrl from "./effect.worklet?worker&url";
import type { EffectNodeOptions, RecipeNodeOptions } from "./effect.worklet";
import { nativeAudioContext } from "./live-audio-context";

/** Built into the page, because the packaged app can't fetch its own files. */
export function effectsBytes(): Uint8Array<ArrayBuffer> {
  const base64 = effectsWasm.slice(effectsWasm.indexOf(",") + 1);
  return Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
}

let compiled: Promise<WebAssembly.Module> | undefined;

function compileEffects(): Promise<WebAssembly.Module> {
  compiled ??= WebAssembly.compile(effectsBytes());
  return compiled;
}

const registered = new WeakMap<Tone.BaseContext, Promise<void>>();

/** Each context needs the worklet once. A failure is tried again with the next effect. */
function registerWorklet(context: Tone.BaseContext): Promise<void> {
  const known = registered.get(context);
  if (known) return known;
  // Tone's own loader goes through a blob: URL, which the app's CSP blocks.
  const registering = nativeAudioContext(context).audioWorklet.addModule(effectWorkletUrl);
  registered.set(context, registering);
  registering.catch(() => registered.delete(context));
  return registering;
}

/** Settles once the effect works in the audio thread. The browser would only play silence if not. */
const startOf = (worklet: AudioWorkletNode) =>
  new Promise<void>((resolve, reject) => {
    worklet.port.onmessage = () => resolve();
    worklet.onprocessorerror = () => reject(new Error("The effect failed in the audio thread"));
  });

type OwnOptions<T> = Omit<T, "module" | "endFrame">;

/**
 * Runs an effect in the audio thread. It is silent until it is ready. Its parameters can be scheduled
 * before then, and arrive once it is.
 */
export function startWorkletEffect(
  ...[name, options, inputs, parameters]: [
    ...(
      | ["effect", OwnOptions<EffectNodeOptions>]
      | ["recipe", OwnOptions<RecipeNodeOptions>]
    ),
    readonly Tone.ToneAudioNode[],
    ReadonlyMap<string, Tone.Signal<"number">>,
  ]
) {
  const context = Tone.getContext();
  const output = new Tone.Gain(1);
  let worklet: AudioWorkletNode | undefined;
  let disposed = false;

  const start = async () => {
    const [module] = await Promise.all([compileEffects(), registerWorklet(context)]);
    if (disposed) return;
    const native = nativeAudioContext(context);
    worklet = context.createAudioWorkletNode(name, {
      numberOfInputs: inputs.length,
      channelCount: 2,
      channelCountMode: "explicit",
      outputChannelCount: [2],
      processorOptions: {
        ...options,
        module,
        endFrame: native instanceof OfflineAudioContext ? native.length : Infinity,
      },
    });
    for (const [parameter, signal] of parameters) signal.connect(worklet.parameters.get(parameter)!);
    for (const [index, input] of inputs.entries()) input.connect(worklet, 0, index);
    Tone.connect(worklet, output);
    await startOf(worklet);
  };

  return {
    output,
    ready: start(),
    dispose(): void {
      disposed = true;
      // Without this the audio thread would keep the effect running.
      worklet?.port.postMessage("stop");
      worklet?.disconnect();
      for (const node of [...parameters.values(), ...inputs, output]) node.dispose();
    },
  };
}

/** The audio thread looks once per block. Half a sample early, rounding can't make it a block late. */
export const justBefore = (audioTime: number) => Math.max(0, audioTime - 0.5 / Tone.getContext().sampleRate);

/** Counted up to here, because the audio thread sees the count with a limited precision. */
const MAX_MOVES = 1000;

/** The effects that are devices of their own. */
export type StockEffectType = EffectType & TrackInsertType;

type SettingName<T extends TrackInsertType> = keyof TrackInsertParams<T> & string;

/** One of the effects package's effects, with the settings of a device. */
function startEffectNode<T extends TrackInsertType>(
  type: EffectType,
  insert: TrackInsertOf<T>,
  inputs: readonly Tone.ToneAudioNode[],
) {
  const specs: readonly TrackInsertParamSpec[] = TRACK_INSERT_PARAM_SPECS[insert.type];
  const values = insert as unknown as TrackInsertParams<T>;
  const settings = specs.map((spec) => {
    const name = spec.name as SettingName<T>;
    return { name, signal: new Tone.Signal<"number">(values[name]) };
  });
  const place = new Tone.Signal<"number">(0);
  let moves = 0;
  const parameters = new Map([
    ...settings.map(({ signal }, index) => [`setting${index}`, signal] as const),
    ["place", place],
  ]);

  return {
    ...startWorkletEffect("effect", { type }, inputs, parameters),
    settings,
    /** Puts a moving effect at a place in its cycle at this audio time. */
    moveTo(turns: number, audioTime: number): void {
      // The whole part only tells one move from the next, also when both go to the same place.
      moves = (moves % MAX_MOVES) + 1;
      place.setValueAtTime(moves + (turns % 1), justBefore(audioTime));
    },
  };
}

export function createEffectNode<T extends StockEffectType>(insert: TrackInsertOf<T>) {
  const input = new Tone.Gain(1);
  return { input, ...startEffectNode<T>(insert.type, insert, [input]) };
}

/** What a compressor is once it listens to another sound, which comes in at `otherInput`. */
export function createDuckerEffectNode(insert: TrackInsertOf<"compressor">) {
  const input = new Tone.Gain(1);
  const otherInput = new Tone.Gain(1);
  const { moveTo: _, ...node } = startEffectNode<"compressor">("ducker", insert, [input, otherInput]);
  return { input, otherInput, ...node };
}
