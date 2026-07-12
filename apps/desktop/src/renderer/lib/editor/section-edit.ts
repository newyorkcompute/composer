import type { Bar, BarRange, Project, Section, SectionId } from "@/lib/project/types";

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

export function sectionRange(section: Section): BarRange {
  return { startBar: section.startBar, endBar: section.endBar };
}

export function barRangesEqual(a: BarRange | null, b: BarRange): boolean {
  return a?.startBar === b.startBar && a.endBar === b.endBar;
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
  return [...sections]
    .sort((a, b) => b.startBar - a.startBar)
    .find((section) => bar >= section.startBar);
}

export function barFromBeat(beat: number, beatsPerBar: number, lengthBars: Bar): Bar {
  if (beatsPerBar <= 0) return 0;
  return clampBar(Math.floor(beat / beatsPerBar), 0, Math.max(0, lengthBars));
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

function sectionLimits(
  project: Project,
  sectionId: SectionId,
): { minStart: Bar; maxEnd: Bar } {
  const sorted = [...project.sections].sort((a, b) => a.startBar - b.startBar);
  const sortedIndex = sorted.findIndex((candidate) => candidate.id === sectionId);
  const prev = sortedIndex > 0 ? sorted[sortedIndex - 1] : undefined;
  const next = sortedIndex >= 0 ? sorted[sortedIndex + 1] : undefined;

  return {
    minStart: Math.max(0, prev?.endBar ?? 0),
    maxEnd: Math.min(project.lengthBars, next?.startBar ?? project.lengthBars),
  };
}
