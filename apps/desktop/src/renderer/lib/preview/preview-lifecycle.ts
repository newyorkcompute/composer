import type { PreviewDiscardedByMainEvent } from "../../../shared/ipc";
import type { StoreAction } from "@composer/song";
import { discardActivePreviewInRenderer } from "./preview-actions";

export function parsePreviewDiscardedByMainEvent(
  input: unknown,
): PreviewDiscardedByMainEvent {
  if (typeof input !== "object" || input === null) {
    throw new Error("Invalid preview discarded event.");
  }
  const candidate = input as Partial<PreviewDiscardedByMainEvent>;
  if (
    typeof candidate.projectGeneration !== "number" ||
    !Number.isInteger(candidate.projectGeneration) ||
    candidate.projectGeneration < 1
  ) {
    throw new Error("Invalid preview discarded event.");
  }
  return { projectGeneration: candidate.projectGeneration };
}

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
