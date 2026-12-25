import {
  explainAddSectionRejection,
  type AddSectionRejectionReason,
} from "@composer/song/section-mutations";
import { applyPatches, createSectionId } from "@composer/song/helpers";
import { getActiveTake } from "@composer/song/store";
import type { Bar, Project, ProjectPatch, ProjectStore } from "@composer/song/types";

export interface PlanChunkInput {
  text: string;
  durationMs: number;
}

export interface SkippedPlanSection {
  name: string;
  reason: AddSectionRejectionReason | "past-project-end";
}

export interface PlanSectionPatchResult {
  patches: ProjectPatch[];
  accepted: string[];
  skipped: SkippedPlanSection[];
}

const REJECTION_LABELS: Record<SkippedPlanSection["reason"], string> = {
  "past-project-end": "past project end",
  "empty-name": "empty name",
  "duplicate-id": "duplicate section id",
  "invalid-bounds": "invalid bounds",
  "out-of-bounds": "out of project bounds",
  overlap: "overlaps an existing section",
  "duplicate-start": "section already starts at this bar",
};

export function planSectionSkipReasonLabel(
  reason: SkippedPlanSection["reason"],
): string {
  return REJECTION_LABELS[reason];
}

export function chunkSectionName(chunk: PlanChunkInput, index: number): string {
  const match = chunk.text.match(/^\s*\[([^\]]+)\]/);
  return match ? match[1].trim() : `Section ${index + 1}`;
}

function projectWithPendingSectionPatches(
  project: Project,
  pendingCommitOnlyPatches: readonly ProjectPatch[],
): Project {
  const sectionPatches = pendingCommitOnlyPatches.filter(
    (patch): patch is Extract<ProjectPatch, { type: "addSection" }> =>
      patch.type === "addSection",
  );
  if (sectionPatches.length === 0) return project;
  return applyPatches(project, sectionPatches);
}

export function buildPlanSectionPatches(
  project: Project,
  chunks: readonly PlanChunkInput[],
  startBar: Bar,
  msPerBar: number,
  pendingCommitOnlyPatches: readonly ProjectPatch[] = [],
): PlanSectionPatchResult {
  const patches: ProjectPatch[] = [];
  const accepted: string[] = [];
  const skipped: SkippedPlanSection[] = [];
  let workingProject = projectWithPendingSectionPatches(
    project,
    pendingCommitOnlyPatches,
  );
  let cursorBar = startBar;
  let elapsedMs = 0;

  for (const [index, chunk] of chunks.entries()) {
    const name = chunkSectionName(chunk, index);
    if (cursorBar >= workingProject.lengthBars) {
      skipped.push({ name, reason: "past-project-end" });
      continue;
    }

    // Rounding where chunks end, not how long they are, keeps later sections on the music.
    elapsedMs += chunk.durationMs;
    const chunkEndBar = Math.max(cursorBar + 1, startBar + Math.round(elapsedMs / msPerBar));
    const endBar = Math.min(chunkEndBar, workingProject.lengthBars);
    if (endBar <= cursorBar) {
      skipped.push({ name, reason: "out-of-bounds" });
      break;
    }

    const section = {
      id: createSectionId("sec"),
      name,
      startBar: cursorBar,
      endBar,
    };
    const rejection = explainAddSectionRejection(workingProject, section);
    if (rejection) {
      skipped.push({ name, reason: rejection });
    } else {
      const patch = { type: "addSection" as const, section };
      patches.push(patch);
      accepted.push(name);
      workingProject = applyPatches(workingProject, [patch]);
    }

    cursorBar = chunkEndBar;
  }

  return { patches, accepted, skipped };
}

export function buildPlanSectionPatchesFromStore(
  store: ProjectStore,
  chunks: readonly PlanChunkInput[],
  startBar: Bar,
  msPerBar: number,
  syncSections: boolean | undefined,
  /** The project grows to this bar when the plan's audio is placed. */
  endBar: Bar,
): PlanSectionPatchResult {
  if (syncSections === false) {
    return { patches: [], accepted: [], skipped: [] };
  }
  const activeTake = getActiveTake(store);
  return buildPlanSectionPatches(
    applyPatches(store.committed, [
      ...(activeTake?.patches.filter((patch) => patch.type === "extendProject") ?? []),
      { type: "extendProject", lengthBars: endBar },
    ]),
    chunks,
    startBar,
    msPerBar,
    activeTake?.commitOnlyPatches ?? [],
  );
}
