import type { AudioReferenceConditioningTarget } from "@/lib/music/audio-reference-conditioning-preview";
import type { AudioStemSeparationTarget } from "@/lib/music/audio-stem-separation-preview";
import type { ProjectStore, StoreAction } from "@composer/song";

/** Dependencies passed to renderer-side chat tool execution. */
export interface ChatToolDeps {
  /** Must already show every change made with `dispatch`. */
  getStore(): ProjectStore;
  dispatch(action: StoreAction): void;
  getProjectGeneration(): number;
  getAudioStemSeparationTarget?(): AudioStemSeparationTarget | null;
  getAudioReferenceConditioningTarget?(): AudioReferenceConditioningTarget | null;
}
