import {
  sectionRange,
  sectionStartingAtBar,
  type SectionBounds,
} from "@/lib/project/section-mutations";
import type { Bar, BarRange, Project, Section, SectionId } from "@/lib/project/types";
import { PALETTE } from "@/lib/ui/palette";
import { pointerXToContentPx, pxToBeat } from "./zoom";

export type { SectionAddDraft, AddSectionRejectionReason, SectionBounds } from "@/lib/project/section-mutations";
export {
  addSectionToProject,
  explainAddSectionRejection,
  normalizeSectionName,
  sectionRange,
  sectionStartingAtBar,
} from "@/lib/project/section-mutations";

export const SECTION_COLOR_SWATCHES = [
  PALETTE.blue500,
  PALETTE.blue400,
  PALETTE.green500,
  PALETTE.yellow500,
  PALETTE.red500,
  PALETTE.pink500,
  PALETTE.tan500,
  PALETTE.neutral400,
] as const;

export type SectionResizeEdge = "start" | "end";

export interface SectionSplitDraft {
  id: SectionId;
  name: string;
  color?: string;
}

export type SectionInsertionPlan =
  | { kind: "split"; sectionId: SectionId; bar: Bar }
  | { kind: "add"; startBar: Bar; endBar: Bar };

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

export function sortedProjectSections(sections: readonly Section[]): Section[] {
  return [...sections].sort(
    (a, b) => a.startBar - b.startBar || a.id.localeCompare(b.id),
  );
}

export function sectionIndexInTimelineOrder(
  sections: readonly Section[],
  sectionId: SectionId,
): number {
  return sortedProjectSections(sections).findIndex(
    (section) => section.id === sectionId,
  );
}

/** Reorder sections left-to-right, keeping each section's duration and repacking from the first bar. */
export function reorderProjectSections(
  project: Project,
  fromIndex: number,
  toIndex: number,
): Project | null {
  const sorted = sortedProjectSections(project.sections);
  if (
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= sorted.length ||
    toIndex >= sorted.length ||
    fromIndex === toIndex
  ) {
    return null;
  }

  const durations = new Map(
    sorted.map((section) => [section.id, section.endBar - section.startBar] as const),
  );
  const order = [...sorted];
  const [moved] = order.splice(fromIndex, 1);
  order.splice(toIndex, 0, moved);

  let cursorBar = sorted[0]?.startBar ?? 0;
  const sections = order.map((section) => {
    const duration = durations.get(section.id) ?? 1;
    const nextSection = {
      ...section,
      startBar: cursorBar,
      endBar: cursorBar + duration,
    };
    cursorBar = nextSection.endBar;
    return nextSection;
  });

  return {
    ...project,
    sections,
    selection: syncSelectionAfterSectionReorder(project, sections),
  };
}

export function resolveSectionReorderTargetIndex(
  project: Project,
  clientX: number,
  laneRectLeft: number,
  pixelsPerBeat: number,
  beatsPerBar: number,
): number {
  const sorted = sortedProjectSections(project.sections);
  if (sorted.length === 0) return 0;

  const bar = barFromLaneClientX(
    clientX,
    laneRectLeft,
    beatsPerBar,
    pixelsPerBeat,
    project.lengthBars,
  );

  for (let index = 0; index < sorted.length; index += 1) {
    const section = sorted[index]!;
    const midpoint = (section.startBar + section.endBar) / 2;
    if (bar < midpoint) return index;
  }

  return sorted.length - 1;
}

export function projectWithSectionReorderPreview(
  project: Project,
  sectionId: SectionId | null,
  toIndex: number | null,
): Project {
  if (!sectionId || toIndex == null) return project;
  const fromIndex = sectionIndexInTimelineOrder(project.sections, sectionId);
  if (fromIndex < 0 || fromIndex === toIndex) return project;
  return reorderProjectSections(project, fromIndex, toIndex) ?? project;
}

/**
 * Bar position of the drop indicator while reordering sections in the
 * original (unrepacked) layout. Returns null when the drag is a no-op.
 */
export function sectionReorderDropIndicatorBar(
  sections: readonly Section[],
  fromIndex: number,
  toIndex: number,
): Bar | null {
  if (fromIndex === toIndex) return null;
  const sorted = sortedProjectSections(sections);
  if (
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= sorted.length ||
    toIndex >= sorted.length
  ) {
    return null;
  }

  if (toIndex < fromIndex) {
    return sorted[toIndex]!.startBar;
  }
  return sorted[toIndex]!.endBar;
}

export function syncSelectionAfterSectionReorder(
  project: Project,
  sections: readonly Section[],
): Project["selection"] {
  const selected = project.selection.barRange;
  if (!selected) return project.selection;

  const previous =
    project.sections.find((section) =>
      barRangesEqual(selected, sectionRange(section)),
    ) ??
    project.sections.find(
      (section) =>
        selected.startBar >= section.startBar && selected.endBar <= section.endBar,
    );
  if (!previous) return project.selection;

  const next = sections.find((section) => section.id === previous.id);
  if (!next) {
    return { ...project.selection, barRange: null };
  }

  return {
    ...project.selection,
    barRange: sectionRange(next),
  };
}

function clampBar(value: Bar, min: Bar, max: Bar): Bar {
  return Math.min(max, Math.max(min, value));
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
