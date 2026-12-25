import { formatBars } from "./format-bars";
import { PALETTE } from "./palette";
import {
  barRangesEqual,
  defaultSectionInsertionColor,
  sectionMatchingBarRange,
  sectionRange,
  sortedProjectSections,
} from "./section-edit";
import { normalizeSectionName } from "./section-mutations";
import {
  MAX_PROJECT_BARS,
  MAX_PROJECT_SECTIONS,
  type Bar,
  type BarRange,
  type Project,
  type ProjectPatch,
  type Section,
  type SectionId,
} from "./types";

export type SectionColor = keyof typeof PALETTE;

export interface SectionEdits {
  add?: ReadonlyArray<BarRange & { id: SectionId; name: string; color?: SectionColor }>;
  update?: ReadonlyArray<{
    sectionId: SectionId;
    name?: string;
    startBar?: Bar;
    endBar?: Bar;
    color?: SectionColor;
  }>;
  remove?: readonly SectionId[];
}

/**
 * The patches for several section changes at once. Only the result has to fit together,
 * so sections can trade places. Says what is wrong instead when it does not.
 */
export function planSectionEdits(
  project: Pick<Project, "sections" | "lengthBars">,
  { add = [], update = [], remove = [] }: SectionEdits,
): { patches: ProjectPatch[] } | { error: string } {
  const known = new Set(project.sections.map(({ id }) => id));
  const named = [...remove, ...update.map(({ sectionId }) => sectionId)];
  const missing = named.find((id) => !known.has(id));
  if (missing !== undefined) return { error: `Section not found: ${missing}.` };
  const repeated = named.find((id, index) => named.indexOf(id) !== index);
  if (repeated !== undefined) return { error: `Section ${repeated} is listed twice.` };

  const updates = new Map(update.map((change) => [change.sectionId, change]));
  const kept = project.sections
    .filter(({ id }) => !remove.includes(id))
    .map((section): Section => {
      const change = updates.get(section.id);
      if (!change) return section;
      return {
        ...section,
        name: change.name ?? section.name,
        startBar: change.startBar ?? section.startBar,
        endBar: change.endBar ?? section.endBar,
        ...(change.color && { color: PALETTE[change.color] }),
      };
    });
  const all = [...kept];
  for (const { color, ...section } of add) {
    all.push({ ...section, color: color ? PALETTE[color] : defaultSectionInsertionColor(all) });
  }

  const sections: Section[] = [];
  for (const section of sortedProjectSections(all)) {
    const name = normalizeSectionName(section.name);
    if (!name) return { error: "A section needs a name." };
    if (section.startBar < 0 || section.endBar <= section.startBar) {
      return { error: `“${name}” has to end after it starts.` };
    }
    const previous = sections.at(-1);
    if (previous && previous.endBar > section.startBar) {
      return {
        error: `“${previous.name}” (${formatBars(previous)}) and “${name}” (${formatBars(section)}) overlap.`,
      };
    }
    sections.push({ ...section, name });
  }
  if (sections.length > MAX_PROJECT_SECTIONS) {
    return { error: `A song can have up to ${MAX_PROJECT_SECTIONS} sections.` };
  }
  const lengthBars = sections.at(-1)?.endBar ?? 0;
  if (lengthBars > MAX_PROJECT_BARS) {
    return { error: `A song can have up to ${MAX_PROJECT_BARS} bars.` };
  }
  return {
    patches: [
      ...(lengthBars > project.lengthBars ? [{ type: "extendProject" as const, lengthBars }] : []),
      { type: "setSections", sections },
    ],
  };
}

/** Replaces the sections. A selected section stays selected where it is now. */
export function withSections(project: Project, sections: readonly Section[]): Project {
  const selected = sectionMatchingBarRange(project.sections, project.selection.barRange);
  if (!selected) return { ...project, sections };
  const next = sections.find(({ id }) => id === selected.id);
  if (next && barRangesEqual(project.selection.barRange, sectionRange(next))) {
    return { ...project, sections };
  }
  const barRange = next ? sectionRange(next) : null;
  return { ...project, sections, selection: { ...project.selection, barRange } };
}
