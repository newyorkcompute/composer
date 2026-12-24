import type { AudioEngine } from "./audio-engine-types";
import { NativeEngine } from "./native-engine";
import { playbackEngine } from "./playback-engine";
import { SwitchingEngine } from "./switching-engine";

export type * from "./audio-engine-types";

/** Null outside the app's own window, as in most tests. */
const nativeHost = globalThis.window?.composer?.nativeEngine;

const switching =
  nativeHost &&
  new SwitchingEngine(
    playbackEngine,
    (onFailure) => new NativeEngine(nativeHost, onFailure),
  );
void nativeHost?.getSetting().then(({ isEnabled }) => switching?.setNativeEnabled(isEnabled));

/** The engine Composer plays through. The interface reaches the sound only through this. */
export const audioEngine: AudioEngine = switching ?? playbackEngine;

/** Applies from the next time playback starts. */
export function setNativeEngineEnabled(enabled: boolean): void {
  switching?.setNativeEnabled(enabled);
}
