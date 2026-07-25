import { normalizeSectionName } from "@/lib/project/helpers";
import type { Bar, BarRange, Project, Section, SectionId } from "@/lib/project/types";
import { pointerXToContentPx, pxToBeat } from "./zoom";

export const SECTION_COLOR_SWATCHES = [
  "#0000ff",
  "#3c8aff",
  "#66c800",
  "#ffd12f",
  "#fc401f",
  "#fea8cd",
  "#b8a581",
  "#717886",
] as const;

export type SectionResizeEdge = "start" | "end";

export interface SectionBounds {
  startBar: Bar;
  endBar: Bar;
}

export interface SectionSplitDraft {
  id: SectionId;
  name: string;
  color?: string;
}

export interface SectionAddDraft {
  id: SectionId;
  name: string;
  startBar: Bar;
  endBar: Bar;
  color?: string;
}

export type SectionInsertionPlan =
  | { kind: "split"; sectionId: SectionId; bar: Bar }
  | { kind: "add"; startBar: Bar; endBar: Bar };

export function sectionRange(section: Section): BarRange {
  return { startBar: section.startBar, endBar: section.endBar };
}

export function barRangesEqual(a: BarRange | null, b: BarRange): boolean {
  return a?.startBar === b.startBar && a.endBar === b.endBar;
}

export function sectionMatchingBarRange(
  sections: readonly Section[],
  barRange: BarRange | null,
): Section | undefined {
  if (!barRange) return undefined;
  return sections.find((section) => barRangesEqual(barRange, sectionRange(section)));
}

export function sectionAtBar(
  sections: readonly Section[],
  bar: Bar,
): Section | undefined {
  return sections.find((section) => bar > section.startBar && bar < section.endBar);
}

export function nearestSectionAtOrBeforeBar(
  sections: readonly Section[],
  bar: Bar,
): Section | undefined {
  return sections
    .toSorted((a, b) => b.startBar - a.startBar)
    .find((section) => bar >= section.startBar);
}

export function barFromBeat(beat: number, beatsPerBar: number, lengthBars: Bar): Bar {
  if (beatsPerBar <= 0) return 0;
  return clampBar(Math.floor(beat / beatsPerBar), 0, Math.max(0, lengthBars));
}

export function barFromLaneClientX(
  clientX: number,
  laneRectLeft: number,
  beatsPerBar: number,
  pixelsPerBeat: number,
  lengthBars: Bar,
): Bar {
  const beat = pxToBeat(pointerXToContentPx(clientX, laneRectLeft), pixelsPerBeat);
  return barFromBeat(beat, beatsPerBar, lengthBars);
}

export function sectionStartingAtBar(
  sections: readonly Section[],
  bar: Bar,
): Section | undefined {
  return sections.find((section) => section.startBar === bar);
}

export function nextSectionStartAfter(
  sections: readonly Section[],
  bar: Bar,
  lengthBars: Bar,
): Bar {
  const nextStarts: Bar[] = [];
  for (const section of sections) {
    if (section.startBar > bar) {
      nextStarts.push(section.startBar);
    }
  }
  const next = nextStarts.toSorted((a, b) => a - b)[0];
  return next ?? lengthBars;
}

export function planSectionInsertion(
  sections: readonly Section[],
  lengthBars: Bar,
  requestedStartBar: Bar,
): SectionInsertionPlan | null {
  const bar = Math.round(requestedStartBar);
  if (!Number.isFinite(bar) || bar < 0 || bar >= lengthBars) return null;
  if (sectionStartingAtBar(sections, bar)) return null;

  const containing = sectionAtBar(sections, bar);
  if (containing) {
    return { kind: "split", sectionId: containing.id, bar };
  }

  const endBar = nextSectionStartAfter(sections, bar, lengthBars);
  if (endBar <= bar) return null;

  return { kind: "add", startBar: bar, endBar };
}

export function defaultSectionInsertionName(
  sections: readonly Section[],
  plan: SectionInsertionPlan,
): string {
  if (plan.kind === "split") {
    const section = sections.find((candidate) => candidate.id === plan.sectionId);
    return section ? `${section.name} 2` : "Section 2";
  }
  return `Section ${sections.length + 1}`;
}

export function defaultSectionInsertionColor(sections: readonly Section[]): string {
  return SECTION_COLOR_SWATCHES[sections.length % SECTION_COLOR_SWATCHES.length];
}

export function clampSectionBounds(
  project: Project,
  sectionId: SectionId,
  bounds: SectionBounds,
): SectionBounds | null {
  const section = project.sections.find((candidate) => candidate.id === sectionId);
  if (!section) return null;

  const { minStart, maxEnd } = sectionLimits(project, sectionId);

  if (maxEnd - minStart < 1) {
    return { startBar: section.startBar, endBar: section.endBar };
  }

  const rawStart = Math.round(bounds.startBar);
  const rawEnd = Math.round(bounds.endBar);
  const startBar = clampBar(rawStart, minStart, maxEnd - 1);
  const endBar = clampBar(rawEnd, startBar + 1, maxEnd);
  return { startBar, endBar };
}

export function moveSectionBounds(
  project: Project,
  sectionId: SectionId,
  deltaBars: number,
): SectionBounds | null {
  const section = project.sections.find((candidate) => candidate.id === sectionId);
  if (!section) return null;

  const duration = section.endBar - section.startBar;
  const { minStart, maxEnd } = sectionLimits(project, sectionId);
  if (maxEnd - minStart < duration) return sectionRange(section);

  const startBar = clampBar(
    section.startBar + Math.round(deltaBars),
    minStart,
    maxEnd - duration,
  );
  return { startBar, endBar: startBar + duration };
}

export function resizeSectionBounds(
  project: Project,
  sectionId: SectionId,
  edge: SectionResizeEdge,
  targetBar: Bar,
): SectionBounds | null {
  const section = project.sections.find((candidate) => candidate.id === sectionId);
  if (!section) return null;
  return clampSectionBounds(project, sectionId, {
    startBar: edge === "start" ? targetBar : section.startBar,
    endBar: edge === "end" ? targetBar : section.endBar,
  });
}

export function addSectionToProject(
  project: Project,
  draft: SectionAddDraft,
): Project | null {
  const name = normalizeSectionName(draft.name);
  if (!name) return null;

  if (project.sections.some((section) => section.id === draft.id)) return null;

  if (!Number.isFinite(draft.startBar) || !Number.isFinite(draft.endBar)) return null;

  const startBar = Math.round(draft.startBar);
  const endBar = Math.round(draft.endBar);
  if (startBar < 0 || endBar > project.lengthBars || endBar <= startBar) return null;

  const bounds = { startBar, endBar };
  if (
    project.sections.some((section) =>
      sectionRangesOverlap(sectionRange(section), bounds),
    )
  ) {
    return null;
  }

  const newSection: Section = {
    id: draft.id,
    name,
    startBar,
    endBar,
    color: draft.color,
  };

  return {
    ...project,
    sections: [...project.sections, newSection].sort(
      (a, b) => a.startBar - b.startBar || a.id.localeCompare(b.id),
    ),
  };
}

export function splitSectionAtBar(
  project: Project,
  sectionId: SectionId,
  splitBar: Bar,
  draft: SectionSplitDraft,
): Project | null {
  const section = project.sections.find((candidate) => candidate.id === sectionId);
  if (!section) return null;
  const bar = Math.round(splitBar);
  if (bar <= section.startBar || bar >= section.endBar) return null;

  const newSection: Section = {
    id: draft.id,
    name: draft.name,
    startBar: bar,
    endBar: section.endBar,
    color: draft.color ?? section.color,
  };

  return {
    ...project,
    sections: project.sections.flatMap((candidate) => {
      if (candidate.id !== sectionId) return [candidate];
      return [{ ...candidate, endBar: bar }, newSection];
    }),
    selection: { ...project.selection, barRange: sectionRange(newSection) },
  };
}

export function syncSelectionAfterSectionUpdate(
  project: Project,
  oldSection: Section,
  nextSection: Section,
): Project["selection"] {
  if (!barRangesEqual(project.selection.barRange, sectionRange(oldSection))) {
    return project.selection;
  }

  return {
    ...project.selection,
    barRange: sectionRange(nextSection),
  };
}

export function selectionAfterSectionRemoval(
  project: Project,
  removedSection: Section,
): Project["selection"] {
  if (!barRangesEqual(project.selection.barRange, sectionRange(removedSection))) {
    return project.selection;
  }

  return {
    ...project.selection,
    barRange: null,
  };
}

function clampBar(value: Bar, min: Bar, max: Bar): Bar {
  return Math.min(max, Math.max(min, value));
}

function sectionRangesOverlap(a: SectionBounds, b: SectionBounds): boolean {
  return a.startBar < b.endBar && a.endBar > b.startBar;
}

function sectionLimits(
  project: Project,
  sectionId: SectionId,
): { minStart: Bar; maxEnd: Bar } {
  const sorted = project.sections.toSorted((a, b) => a.startBar - b.startBar);
  const sortedIndex = sorted.findIndex((candidate) => candidate.id === sectionId);
  const prev = sortedIndex > 0 ? sorted[sortedIndex - 1] : undefined;
  const next = sortedIndex >= 0 ? sorted[sortedIndex + 1] : undefined;

  return {
    minStart: Math.max(0, prev?.endBar ?? 0),
    maxEnd: Math.min(project.lengthBars, next?.startBar ?? project.lengthBars),
  };
}
