import type { PreviewDiscardedByMainEvent } from "../../../shared/ipc";
import type { StoreAction } from "@composer/song";
import { discardActivePreviewInRenderer } from "./preview-actions";

/** Clears in-memory preview after main already rejected the manifest. */
export function handlePreviewDiscardedByMain(
  event: PreviewDiscardedByMainEvent,
  currentGeneration: number,
  dispatch: (action: StoreAction) => void,
): boolean {
  if (event.projectGeneration !== currentGeneration) return false;
  discardActivePreviewInRenderer(dispatch);
  return true;
}
