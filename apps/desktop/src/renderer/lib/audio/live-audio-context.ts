import * as Tone from "tone";

/** The browser's own context behind one of Tone's, for features that Tone does not wrap. */
export function nativeAudioContext({ rawContext }: Tone.BaseContext): BaseAudioContext {
  return (rawContext as unknown as { _nativeContext: BaseAudioContext })._nativeContext;
}

/** The browser's own node behind one of Tone's. */
export function nativeAudioNode<Node extends AudioNode>(node: Node): Node {
  return (node as unknown as { _nativeAudioNode: Node })._nativeAudioNode;
}

/** TypeScript doesn't know yet that Chromium's can choose where it plays. */
type LiveAudioContext = AudioContext & { setSinkId: (deviceId: string) => Promise<void> };

export function liveAudioContext(): LiveAudioContext {
  return nativeAudioContext(Tone.getContext()) as LiveAudioContext;
}
