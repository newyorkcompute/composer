import type { AudioEngine } from "./audio-engine-types";
import { playbackEngine } from "./playback-engine";

export type * from "./audio-engine-types";

/** The engine Composer plays through. The interface reaches the sound only through this. */
export const audioEngine: AudioEngine = playbackEngine;
