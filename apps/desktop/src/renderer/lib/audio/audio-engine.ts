import type { AudioEngine } from "./audio-engine-types";
import { nativeExports } from "./native-bounce";
import { NativeEngine } from "./native-engine";
import { playbackEngine } from "./playback-engine";
import type { PluginPlace } from "./plugins";
import { SwitchingEngine } from "./switching-engine";

export type * from "./audio-engine-types";

/** Null outside the app's own window, as in most tests. */
const nativeHost = globalThis.window?.composer?.nativeEngine;

const switching =
  nativeHost &&
  new SwitchingEngine(
    playbackEngine,
    (listeners) => new NativeEngine(nativeHost, listeners),
    nativeExports(nativeHost),
    () => nativeHost.listPlugins(),
  );
void nativeHost?.getSetting().then(({ isEnabled }) => setNativeEngineEnabled(isEnabled));

/** The engine Composer plays through. The interface reaches the sound only through this. */
export const audioEngine: AudioEngine = switching ?? playbackEngine;

/** Applies to notes played by hand, and from the next time playback starts. */
export function setNativeEngineEnabled(enabled: boolean): void {
  switching?.setNativeEnabled(enabled);
}

/** Show the window of a plugin, or do so as soon as the song has it there. */
export function openPlugin(place: PluginPlace): void {
  switching?.openPlugin(place);
}

/** Called when someone has changed a plugin's settings in its window. */
export function onPluginChange(
  listener: Parameters<SwitchingEngine["onPluginChange"]>[0],
): () => void {
  return switching?.onPluginChange(listener) ?? (() => {});
}
