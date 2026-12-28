import {
  sectionRange,
  sectionStartingAtBar,
  type SectionBounds,
} from "./section-mutations";
import type { Bar, BarRange, Project, Section, SectionId } from "./types";
import { PALETTE } from "./palette";

export type { SectionAddDraft, AddSectionRejectionReason, SectionBounds } from "./section-mutations";
export {
  addSectionToProject,
  explainAddSectionRejection,
  normalizeSectionName,
  sectionRange,
  sectionStartingAtBar,
} from "./section-mutations";

export const SECTION_COLOR_SWATCHES = [
  PALETTE.amber,
  PALETTE.coral,
  PALETTE.teal,
  PALETTE.violet,
  PALETTE.sky,
  PALETTE.pink,
  PALETTE.lime,
  PALETTE.gray,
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

export function barRangesEqual(a: BarRange | null, b: BarRange | null): boolean {
  if (a === null || b === null) return a === b;
  return a.startBar === b.startBar && a.endBar === b.endBar;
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

export function barFromBeat(beat: number, beatsPerBar: number, lengthBars: Bar): Bar {
  if (beatsPerBar <= 0) return 0;
  return clampBar(Math.floor(beat / beatsPerBar), 0, Math.max(0, lengthBars));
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

/** The base with the first number from `number` on that no section uses. */
function numberedName(sections: readonly Section[], base: string, number: number): string {
  const taken = new Set(sections.map((section) => section.name.toLowerCase()));
  let free = number;
  while (taken.has(`${base} ${free}`.toLowerCase())) free += 1;
  return `${base} ${free}`;
}

/** Splitting "Chorus" makes a "Chorus 2", and splitting that makes a "Chorus 3". */
export function defaultSectionInsertionName(
  sections: readonly Section[],
  plan: SectionInsertionPlan,
): string {
  if (plan.kind === "add") return numberedName(sections, "Section", sections.length + 1);

  const name = sections.find((section) => section.id === plan.sectionId)?.name ?? "Section";
  // A longer number, such as in "Summer 1999", belongs to the name.
  const [, base = name, number = "1"] = /^(.*\S) (\d{1,2})$/.exec(name) ?? [];
  return numberedName(sections, base, Number(number) + 1);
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

/**
 * The bar line where a dragged section goes when it is dropped at `position`, a bar with a
 * fraction. Other sections stay whole. Null if it would stay where it is.
 */
export function sectionDropBar(
  { sections, lengthBars }: Pick<Project, "sections" | "lengthBars">,
  dragged: Section,
  position: Bar,
): Bar | null {
  const under = sections.find(
    ({ id, startBar, endBar }) =>
      id !== dragged.id && position >= startBar && position < endBar,
  );
  const bar = under
    ? position < (under.startBar + under.endBar) / 2
      ? under.startBar
      : under.endBar
    : clampBar(Math.round(position), 0, lengthBars);
  return bar >= dragged.startBar && bar <= dragged.endBar ? null : bar;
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
