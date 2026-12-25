import * as Tone from "tone";
import { nativeAudioContext, nativeAudioNode } from "./live-audio-context";

/** By default Tone looks for events only after rendering past them, up to 3 ms late. */
const LOOK_AHEAD_SECONDS = 0.1;

/** How much of a render has its sounds created at a time. */
const WINDOW_SECONDS = 0.25;

type RenderEvent = { time: number; run: () => void };

/** Runs something shortly before the render reaches `time`, in seconds. */
export type ScheduleDuringRender = (time: number, run: () => void) => void;

/**
 * Pauses the render once per window to run the events of the next one. Creating every
 * sound up front would make each moment of a render carry all the sounds still to come,
 * so a song twice as long would take four times as long.
 */
function runDuringRender(
  context: OfflineAudioContext,
  events: readonly RenderEvent[],
  durationSeconds: number,
): Promise<void> {
  const queue = [...events].sort((a, b) => a.time - b.time);
  let next = 0;
  const runUntil = (seconds: number) => {
    while (next < queue.length && queue[next]!.time < seconds) queue[next++]!.run();
  };
  runUntil(2 * WINDOW_SECONDS);
  return new Promise((resolve, reject) => {
    const pauseAt = (seconds: number) => {
      // Whatever starts within a window of `seconds` has been created already.
      if (next === queue.length || seconds + WINDOW_SECONDS >= durationSeconds) {
        resolve();
        return;
      }
      context
        .suspend(seconds)
        .then(() => {
          try {
            runUntil(seconds + 2 * WINDOW_SECONDS);
            pauseAt(seconds + WINDOW_SECONDS);
          } finally {
            void context.resume();
          }
        })
        .catch(reject);
    };
    pauseAt(WINDOW_SECONDS);
  });
}

/**
 * A browser node that plays into one of Tone's, for sounds that start mid-render.
 * Call it while building the graph. The silent source is what makes Tone connect `node`.
 */
export function nativeInput(node: Tone.ToneAudioNode): GainNode {
  const input = new Tone.Gain();
  input.connect(node);
  const silence = input.context.createConstantSource();
  silence.offset.value = 0;
  Tone.connect(silence, input);
  silence.start(0);
  return nativeAudioNode(input.input);
}

/**
 * Tone.Offline, safe to run in parallel and beside live playback.
 *
 * New Tone nodes join a context shared by the whole window. Tone.Offline holds
 * that context until an async callback settles, and for good if it throws.
 * Here it is held only for the synchronous `buildGraph` call, so create every
 * node there and return a promise for anything the render has to wait for.
 *
 * Sounds that start later go in `schedule`. Tone connects its nodes only as a render
 * begins, so those have to use the browser's own nodes and play into a {@link nativeInput}.
 */
export async function renderOffline(
  buildGraph: (
    context: Tone.OfflineContext,
    schedule: ScheduleDuringRender,
  ) => Promise<unknown>,
  durationSeconds: number,
  numberOfChannels: number,
  sampleRate: number,
): Promise<Tone.ToneAudioBuffer> {
  const sharedContext = Tone.getContext();
  const context = new Tone.OfflineContext(numberOfChannels, durationSeconds, sampleRate);
  context.lookAhead = LOOK_AHEAD_SECONDS;
  const events: RenderEvent[] = [];
  let ready: Promise<unknown>;
  Tone.setContext(context);
  try {
    ready = buildGraph(context, (time, run) => events.push({ time, run }));
  } finally {
    Tone.setContext(sharedContext);
  }
  await ready;
  if (events.length === 0) return context.render();
  const eventsDone = runDuringRender(
    nativeAudioContext(context) as OfflineAudioContext,
    events,
    durationSeconds,
  );
  const [rendered] = await Promise.all([context.render(), eventsDone]);
  return rendered;
}
