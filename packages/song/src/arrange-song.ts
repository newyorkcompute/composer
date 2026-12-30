import {
  arrangeBars,
  arrangementProblem,
  deleteBarsPieces,
  duplicateBarsPieces,
  insertBarsPieces,
  moveBarsPieces,
} from "./arrange-bars";
import { sectionRange } from "./section-edit";
import type { Bar, BarRange, Project, ProjectPatch, SectionId, SongPiece } from "./types";

/** A section, or any bars. */
interface BarsTarget extends Partial<BarRange> {
  sectionId?: SectionId;
}

/** `toBar` and `atBar` are bar lines of the song just before the change. */
export type SongArrangement =
  | (BarsTarget & { type: "repeat"; copies: number; toBar?: Bar })
  | (BarsTarget & { type: "move"; toBar: Bar })
  | (BarsTarget & { type: "delete" })
  | { type: "insertEmptyBars"; atBar: Bar; bars: number };

type ArrangeBarsPatch = Extract<ProjectPatch, { type: "arrangeBars" }>;

/**
 * The patches for several changes to the form of the song, each made to what the ones
 * before it leave. Says what is wrong instead when one of them can't be made.
 */
export function planSongArrangement(
  project: Project,
  changes: readonly SongArrangement[],
  idSeed: string,
): { patches: ArrangeBarsPatch[] } | { error: string } {
  const patches: ArrangeBarsPatch[] = [];
  let song = project;
  for (const change of changes) {
    const planned = piecesFor(song, change);
    if ("error" in planned) return planned;
    const patch: ArrangeBarsPatch = {
      type: "arrangeBars",
      pieces: planned.pieces,
      idSeed: `${idSeed}-${patches.length}`,
    };
    const arranged = arrangeBars(song, patch);
    const error = arrangementProblem(song, arranged);
    if (error !== null) return { error };
    patches.push(patch);
    song = arranged;
  }
  return { patches };
}

function piecesFor(
  song: Project,
  change: SongArrangement,
): { pieces: SongPiece[] } | { error: string } {
  const line = change.type === "insertEmptyBars" ? change.atBar : "toBar" in change ? change.toBar : undefined;
  if (line !== undefined && line > song.lengthBars) {
    return { error: `Bar ${line + 1} is past the end of the song, which has ${song.lengthBars} bars.` };
  }
  if (change.type === "insertEmptyBars") return { pieces: insertBarsPieces(song, change) };

  const target = targetBars(song, change);
  if ("error" in target) return target;
  switch (change.type) {
    case "repeat":
      return { pieces: duplicateBarsPieces(song, target, change) };
    case "delete":
      return { pieces: deleteBarsPieces(song, target) };
    case "move":
      return change.toBar >= target.startBar && change.toBar <= target.endBar
        ? { error: "Those bars are already there." }
        : { pieces: moveBarsPieces(song, target, change.toBar) };
  }
}

function targetBars(
  { sections, lengthBars }: Project,
  { sectionId, startBar, endBar }: BarsTarget,
): BarRange | { error: string } {
  if (sectionId !== undefined) {
    const section = sections.find(({ id }) => id === sectionId);
    return section ? sectionRange(section) : { error: `Section not found: ${sectionId}.` };
  }
  if (startBar === undefined || endBar === undefined) {
    return { error: "Give a sectionId, or both startBar and endBar." };
  }
  if (endBar <= startBar) return { error: "endBar has to be after startBar." };
  if (endBar > lengthBars) return { error: `The song has only ${lengthBars} bars.` };
  return { startBar, endBar };
}
