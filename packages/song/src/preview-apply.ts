import { applyPatches } from "./helpers";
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
  // Sections can sit in bars that the take itself adds.
  const grown = applyPatches(
    committed,
    take.patches.filter((patch) => patch.type === "extendProject"),
  );
  return preflightCommitOnlySectionPatches(grown, take.commitOnlyPatches);
}

/** True when the active preview take can be committed without partial apply. */
export function canApplyPreview(state: ProjectStore): boolean {
  if (!state.preview) return false;
  const take =
    state.preview.takes.find((t) => t.id === state.preview!.activeTakeId) ?? null;
  return canApplyPreviewTake(state.committed, take);
}

/** Keep conflicting sections available for manual review. */
export function shouldAutoApplyAudio(state: ProjectStore): boolean {
  return state.preview?.autoApply === true && canApplyPreview(state);
}

/** Runs preflight, commits the active preview take, then runs post-commit cleanup. */
export function commitPreviewWhenAllowed(
  state: ProjectStore,
  dispatch: (action: StoreAction) => void,
  onCommitted: () => void,
): boolean {
  if (!canApplyPreview(state)) return false;
  dispatch({ type: "APPLY_PREVIEW" });
  onCommitted();
  return true;
}
