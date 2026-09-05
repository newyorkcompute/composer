import {
  addSectionToProject,
  explainAddSectionRejection,
} from "./section-mutations";
import type { PreviewTake, Project, ProjectPatch, ProjectStore, StoreAction } from "./types";

/** Simulates commit-only section patches against the current committed project. */
export function preflightCommitOnlySectionPatches(
  project: Project,
  commitOnlyPatches: readonly ProjectPatch[] | undefined,
): boolean {
  if (!commitOnlyPatches?.length) return true;

  let working = project;
  for (const patch of commitOnlyPatches) {
    if (patch.type !== "addSection") continue;
    if (explainAddSectionRejection(working, patch.section)) return false;
    const next = addSectionToProject(working, patch.section);
    if (!next) return false;
    working = next;
  }
  return true;
}

export function canApplyPreviewTake(
  committed: Project,
  take: PreviewTake | null,
): boolean {
  if (!take) return false;
  return preflightCommitOnlySectionPatches(committed, take.commitOnlyPatches);
}

/** True when the active preview take can be committed without partial apply. */
export function canApplyPreview(state: ProjectStore): boolean {
  if (!state.preview) return false;
  const take =
    state.preview.takes.find((t) => t.id === state.preview!.activeTakeId) ?? null;
  return canApplyPreviewTake(state.committed, take);
}

/** Runs preflight, optional side effects, then commits the active preview take. */
export function commitPreviewWhenAllowed(
  state: ProjectStore,
  dispatch: (action: StoreAction) => void,
  onAllowed: () => void,
): boolean {
  if (!canApplyPreview(state)) return false;
  onAllowed();
  dispatch({ type: "APPLY_PREVIEW" });
  return true;
}
