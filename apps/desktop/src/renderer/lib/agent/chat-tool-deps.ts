import type { AudioReferenceConditioningTarget } from "@/lib/music/audio-reference-conditioning-preview";
import type { AudioStemSeparationTarget } from "@/lib/music/audio-stem-separation-preview";
import type { ProjectStore, StoreAction } from "@/lib/project";

/** Dependencies passed to renderer-side chat tool execution. */
export interface ChatToolDeps {
  getStore(): ProjectStore;
  dispatch(action: StoreAction): void;
  getProjectGeneration(): number;
  getAudioStemSeparationTarget?(): AudioStemSeparationTarget | null;
  getAudioReferenceConditioningTarget?(): AudioReferenceConditioningTarget | null;
}
