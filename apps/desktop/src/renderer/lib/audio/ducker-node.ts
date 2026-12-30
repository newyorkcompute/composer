import type * as Tone from "tone";
import type { TrackInsertOf } from "@composer/song/track-inserts";
import { createDuckerEffectNode } from "./effect-node";
import { HoldBack } from "./hold-back";

/**
 * A compressor that listens to another track. The browser's own can only listen to the sound that
 * it turns down, so the effects package has one for this. It is as late as the browser's.
 */
export function createDuckerNode(insert: TrackInsertOf<"compressor">) {
  const { input, otherInput, dispose, ...effect } = createDuckerEffectNode(insert);
  const soundWait = new HoldBack();
  const otherWait = new HoldBack();
  soundWait.set(0);
  otherWait.set(0);
  soundWait.output.connect(input);
  otherWait.output.connect(otherInput);
  let heard: Tone.ToneAudioNode | null = null;

  return {
    ...effect,
    input: soundWait.input,
    /** Listens to another sound, or to none. That comes this much earlier than its own. */
    listenTo(source: Tone.ToneAudioNode | null, aheadSeconds: number): void {
      soundWait.set(Math.max(0, -aheadSeconds));
      otherWait.set(Math.max(0, aheadSeconds));
      if (source === heard) return;
      // A track that is gone has taken its connections with it.
      if (heard && !heard.disposed) heard.disconnect(otherWait.input);
      source?.connect(otherWait.input);
      heard = source;
    },
    dispose(): void {
      if (heard && !heard.disposed) heard.disconnect(otherWait.input);
      dispose();
      soundWait.dispose();
      otherWait.dispose();
    },
  };
}
