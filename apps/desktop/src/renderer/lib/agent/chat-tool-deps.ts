import type { AudioReferenceConditioningTarget } from "@/lib/music/audio-reference-conditioning-preview";
import type { ProjectStore, StoreAction } from "@composer/song";

/** Dependencies passed to renderer-side chat tool execution. */
export interface ChatToolDeps {
  /** Must already show every change made with `dispatch`. */
  getStore(): ProjectStore;
  dispatch(action: StoreAction): void;
  getProjectGeneration(): number;
  getAudioReferenceConditioningTarget?(): AudioReferenceConditioningTarget | null;
}
