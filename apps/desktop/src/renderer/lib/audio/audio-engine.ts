import type { AudioEngine } from "./audio-engine-types";
import type { TrackPlugin } from "@composer/song";
import { nativeExports } from "./native-bounce";
import { NativeEngine } from "./native-engine";
import { playbackEngine } from "./playback-engine";
import { plugins } from "./plugins";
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
  );
void nativeHost?.getSetting().then(({ isEnabled }) => setNativeEngineEnabled(isEnabled));

/** The engine Composer plays through. The interface reaches the sound only through this. */
export const audioEngine: AudioEngine = switching ?? playbackEngine;

let isNativeEnabled = false;

/** Applies to notes played by hand, and from the next time playback starts. */
export function setNativeEngineEnabled(enabled: boolean): void {
  switching?.setNativeEnabled(enabled);
  isNativeEnabled = enabled;
  if (!enabled) plugins.setAvailable([]);
  else {
    void nativeHost?.listPlugins().then((found) => {
      // It may have been turned off while they were looked for.
      if (!isNativeEnabled) return;
      plugins.setAvailable(found);
      switching?.loadInstruments();
    });
  }
}

/** Show the window of the plugin on a track, or do so as soon as the track has one. */
export function openTrackPlugin(trackId: string): void {
  switching?.openPlugin(trackId);
}

/** Called when someone has changed a plugin's settings in its window. */
export function onTrackPluginChange(
  listener: (trackId: string, plugin: TrackPlugin) => void,
): () => void {
  return switching?.onPluginChange(listener) ?? (() => {});
}
