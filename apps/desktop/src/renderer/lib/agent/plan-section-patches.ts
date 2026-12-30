import {
  explainAddSectionRejection,
  type AddSectionRejectionReason,
} from "@composer/song/section-mutations";
import { applyPatches, createSectionId } from "@composer/song/helpers";
import { getActiveTake } from "@composer/song/helpers";
import type { TimedSection } from "@composer/ai-music/result";
import type { Bar, BarRange, Project, ProjectPatch, ProjectStore } from "@composer/song/types";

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

/** The song as long as it will be once new audio is placed, after what the chat has already staged. */
function projectExtendedTo(store: ProjectStore, endBar: Bar): Project {
  return applyPatches(store.committed, [
    ...(getActiveTake(store)?.patches.filter((patch) => patch.type === "extendProject") ?? []),
    { type: "extendProject", lengthBars: endBar },
  ]);
}

interface SectionSpan {
  name: string;
  startBar: Bar;
  endBar: Bar;
}

/** Adds the sections that fit, up to the end of the project. Sections it already has stay. */
function buildSectionPatches(
  project: Project,
  spans: readonly SectionSpan[],
  pendingCommitOnlyPatches: readonly ProjectPatch[],
): PlanSectionPatchResult {
  const patches: ProjectPatch[] = [];
  const accepted: string[] = [];
  const skipped: SkippedPlanSection[] = [];
  let workingProject = projectWithPendingSectionPatches(project, pendingCommitOnlyPatches);

  for (const { name, startBar, endBar } of spans) {
    if (startBar >= workingProject.lengthBars) {
      skipped.push({ name, reason: "past-project-end" });
      continue;
    }
    const section = {
      id: createSectionId("sec"),
      name,
      startBar,
      endBar: Math.min(endBar, workingProject.lengthBars),
    };
    const rejection = explainAddSectionRejection(workingProject, section);
    if (rejection) {
      skipped.push({ name, reason: rejection });
      continue;
    }
    const patch = { type: "addSection" as const, section };
    patches.push(patch);
    accepted.push(name);
    workingProject = applyPatches(workingProject, [patch]);
  }

  return { patches, accepted, skipped };
}

export function buildPlanSectionPatches(
  project: Project,
  chunks: readonly PlanChunkInput[],
  startBar: Bar,
  msPerBar: number,
  pendingCommitOnlyPatches: readonly ProjectPatch[] = [],
): PlanSectionPatchResult {
  let cursorBar = startBar;
  let elapsedMs = 0;
  const spans = chunks.map((chunk, index) => {
    const spanStart = cursorBar;
    // Rounding where chunks end, not how long they are, keeps later sections on the music.
    elapsedMs += chunk.durationMs;
    cursorBar = Math.max(spanStart + 1, startBar + Math.round(elapsedMs / msPerBar));
    return { name: chunkSectionName(chunk, index), startBar: spanStart, endBar: cursorBar };
  });
  return buildSectionPatches(project, spans, pendingCommitOnlyPatches);
}

/** Sections for the verse, chorus and other sections of a song that starts at a bar. */
export function buildTimedSectionPatches(
  store: ProjectStore,
  sections: readonly TimedSection[],
  { startBar, endBar, msPerBar }: BarRange & { msPerBar: number },
): PlanSectionPatchResult {
  const barAt = (ms: number) => Math.min(endBar, startBar + Math.round(ms / msPerBar));
  const spans = sections
    .map(({ name, startMs, endMs }, index) => {
      const nextStart = sections[index + 1]?.startMs;
      const nextBar = nextStart === undefined ? endBar : barAt(nextStart);
      return {
        name,
        startBar: barAt(startMs),
        endBar: endMs === undefined ? nextBar : Math.min(nextBar, barAt(endMs)),
      };
    })
    // Less than half a bar, or after the end of the audio.
    .filter((span) => span.endBar > span.startBar);
  return buildSectionPatches(
    projectExtendedTo(store, endBar),
    spans,
    getActiveTake(store)?.commitOnlyPatches ?? [],
  );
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
  return buildPlanSectionPatches(
    projectExtendedTo(store, endBar),
    chunks,
    startBar,
    msPerBar,
    getActiveTake(store)?.commitOnlyPatches ?? [],
  );
}
