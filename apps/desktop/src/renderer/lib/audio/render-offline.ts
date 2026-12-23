import * as Tone from "tone";

/**
 * Tone.Offline, safe to run in parallel and beside live playback.
 *
 * New Tone nodes join a context shared by the whole window. Tone.Offline holds
 * that context until an async callback settles, and for good if it throws.
 * Here it is held only for the synchronous `buildGraph` call, so create every
 * node there and return a promise for anything the render has to wait for.
 */
export async function renderOffline(
  buildGraph: (context: Tone.OfflineContext) => Promise<unknown>,
  durationSeconds: number,
  numberOfChannels: number,
  sampleRate: number,
): Promise<Tone.ToneAudioBuffer> {
  const sharedContext = Tone.getContext();
  const context = new Tone.OfflineContext(numberOfChannels, durationSeconds, sampleRate);
  let ready: Promise<unknown>;
  Tone.setContext(context);
  try {
    ready = buildGraph(context);
  } finally {
    Tone.setContext(sharedContext);
  }
  await ready;
  return context.render();
}
