import * as Tone from "tone";

/** The browser's own context behind one of Tone's, for features that Tone does not wrap. */
export function nativeAudioContext({ rawContext }: Tone.BaseContext): BaseAudioContext {
  return (rawContext as unknown as { _nativeContext: BaseAudioContext })._nativeContext;
}

export function liveAudioContext(): AudioContext {
  return nativeAudioContext(Tone.getContext()) as AudioContext;
}
