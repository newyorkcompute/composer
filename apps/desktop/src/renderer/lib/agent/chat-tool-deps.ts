import type { AudioReferenceConditioningTarget } from "@/lib/music/audio-reference-conditioning-preview";
import type { MoveCycleWithBars } from "@/hooks/useCycleWithSong";
import type { ProjectStore, StoreAction } from "@composer/song";

/** Dependencies passed to renderer-side chat tool execution. */
export interface ChatToolDeps {
  /** Must already show every change made with `dispatch`. */
  getStore(): ProjectStore;
  dispatch(action: StoreAction): void;
  getProjectGeneration(): number;
  /** Counts the user's messages. Missing for tools that other apps call, which have no chat. */
  getUserTurn?(): number;
  /** Keeps the cycle over its music. Missing where there is no timeline. */
  moveCycleWithBars?: MoveCycleWithBars;
  getAudioReferenceConditioningTarget?(): AudioReferenceConditioningTarget | null;
}
