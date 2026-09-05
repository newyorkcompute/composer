import type { Bar, BarRange, Project, Section, SectionId } from "./types";

export const MAX_SECTION_NAME_LENGTH = 200;

export interface SectionAddDraft {
  id: SectionId;
  name: string;
  startBar: Bar;
  endBar: Bar;
  color?: string;
}

export interface SectionBounds {
  startBar: Bar;
  endBar: Bar;
}

export type AddSectionRejectionReason =
  | "empty-name"
  | "duplicate-id"
  | "invalid-bounds"
  | "out-of-bounds"
  | "overlap"
  | "duplicate-start";

/** Trim, reject empty names, and cap length. Returns null when the result would be empty. */
export function normalizeSectionName(name: string): string | null {
  const trimmed = name.trim();
  if (!trimmed) return null;
  return trimmed.slice(0, MAX_SECTION_NAME_LENGTH);
}

export function sectionRange(section: Section): BarRange {
  return { startBar: section.startBar, endBar: section.endBar };
}

export function sectionStartingAtBar(
  sections: readonly Section[],
  bar: Bar,
): Section | undefined {
  return sections.find((section) => section.startBar === bar);
}

export function explainAddSectionRejection(
  project: Project,
  draft: SectionAddDraft,
): AddSectionRejectionReason | null {
  const name = normalizeSectionName(draft.name);
  if (!name) return "empty-name";

  if (project.sections.some((section) => section.id === draft.id)) return "duplicate-id";

  if (!Number.isFinite(draft.startBar) || !Number.isFinite(draft.endBar)) {
    return "invalid-bounds";
  }

  const startBar = Math.round(draft.startBar);
  const endBar = Math.round(draft.endBar);
  if (startBar < 0 || endBar > project.lengthBars || endBar <= startBar) {
    return startBar >= project.lengthBars || endBar <= startBar
      ? "out-of-bounds"
      : "invalid-bounds";
  }

  if (sectionStartingAtBar(project.sections, startBar)) return "duplicate-start";

  const bounds = { startBar, endBar };
  if (
    project.sections.some((section) =>
      sectionRangesOverlap(sectionRange(section), bounds),
    )
  ) {
    return "overlap";
  }

  return null;
}

export function addSectionToProject(
  project: Project,
  draft: SectionAddDraft,
): Project | null {
  if (explainAddSectionRejection(project, draft)) return null;

  const name = normalizeSectionName(draft.name);
  if (!name) return null;

  const startBar = Math.round(draft.startBar);
  const endBar = Math.round(draft.endBar);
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

function sectionRangesOverlap(a: SectionBounds, b: SectionBounds): boolean {
  return a.startBar < b.endBar && a.endBar > b.startBar;
}
