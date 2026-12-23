import * as Tone from "tone";

/** The browser's own context behind Tone, for features that Tone does not wrap. */
export function liveAudioContext(): AudioContext {
  const { _nativeContext } = Tone.getContext().rawContext as unknown as {
    _nativeContext: AudioContext;
  };
  return _nativeContext;
}
