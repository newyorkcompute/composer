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
import type { EffectNodeOptions } from "./effect.worklet";
import { nativeAudioContext } from "./live-audio-context";

let compiled: Promise<WebAssembly.Module> | undefined;

/** Built into the page, because the packaged app can't fetch its own files. */
function compileEffects(): Promise<WebAssembly.Module> {
  const base64 = effectsWasm.slice(effectsWasm.indexOf(",") + 1);
  compiled ??= WebAssembly.compile(Uint8Array.from(atob(base64), (char) => char.charCodeAt(0)));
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

/** Counted up to here, because the audio thread sees the count with a limited precision. */
const MAX_MOVES = 1000;

/** The effects that are devices of their own. */
export type StockEffectType = EffectType & TrackInsertType;

type SettingName<T extends TrackInsertType> = keyof TrackInsertParams<T> & string;

/**
 * Runs one of the effects package's effects in the audio thread, with the settings of a device. It
 * is silent until it is ready. Its settings can be scheduled before then, and arrive once it is.
 */
function startEffectNode<T extends TrackInsertType>(
  type: EffectType,
  insert: TrackInsertOf<T>,
  inputs: readonly Tone.ToneAudioNode[],
) {
  const context = Tone.getContext();
  const specs: readonly TrackInsertParamSpec[] = TRACK_INSERT_PARAM_SPECS[insert.type];
  const values = insert as TrackInsertParams<T>;
  const output = new Tone.Gain(1);
  const settings = specs.map((spec) => {
    const name = spec.name as SettingName<T>;
    return { name, signal: new Tone.Signal<"number">(values[name]) };
  });
  const place = new Tone.Signal(0);
  let moves = 0;
  let worklet: AudioWorkletNode | undefined;
  let disposed = false;

  const start = async () => {
    const [module] = await Promise.all([compileEffects(), registerWorklet(context)]);
    if (disposed) return;
    const native = nativeAudioContext(context);
    worklet = context.createAudioWorkletNode("effect", {
      numberOfInputs: inputs.length,
      channelCount: 2,
      channelCountMode: "explicit",
      outputChannelCount: [2],
      processorOptions: {
        type,
        module,
        endFrame: native instanceof OfflineAudioContext ? native.length : Infinity,
      } satisfies EffectNodeOptions,
    });
    for (const [index, { signal }] of settings.entries()) {
      signal.connect(worklet.parameters.get(`setting${index}`)!);
    }
    place.connect(worklet.parameters.get("place")!);
    for (const [index, input] of inputs.entries()) input.connect(worklet, 0, index);
    Tone.connect(worklet, output);
    await startOf(worklet);
  };

  return {
    output,
    settings,
    ready: start(),
    /** Puts a moving effect at a place in its cycle at this audio time. */
    moveTo(turns: number, audioTime: number): void {
      // The whole part only tells one move from the next, also when both go to the same place.
      moves = (moves % MAX_MOVES) + 1;
      // The audio thread looks once per block. Half a sample early, rounding can't make it a block late.
      const time = Math.max(0, audioTime - 0.5 / context.sampleRate);
      place.setValueAtTime(moves + (turns % 1), time);
    },
    dispose(): void {
      disposed = true;
      // Without this the audio thread would keep the effect running.
      worklet?.port.postMessage("stop");
      worklet?.disconnect();
      for (const { signal } of settings) signal.dispose();
      for (const node of [...inputs, output, place]) node.dispose();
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
