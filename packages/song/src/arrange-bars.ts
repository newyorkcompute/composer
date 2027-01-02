import { arrangeLane } from "./arrange-automation";
import { MIN_CLIP_DURATION_BEATS, shiftNotes, splitAudioClipAtBeat, splitMidiClipAtBeat } from "./clip-edit";
import { automationBaseValue } from "./automation-targets";
import { automationChannels, masterChannel, type AutomationChannel } from "./device-channel";
import { withNewTakeNoteIds } from "./midi-clip-takes";
import { MAX_CLIPS_PER_TRACK } from "./project-file";
import { sortedProjectSections } from "./section-edit";
import { barBeats } from "./time-signature";
import { MAX_AUTOMATION_POINTS_PER_LANE } from "./track-automation";
import {
  MAX_PROJECT_BARS,
  MAX_PROJECT_SECTIONS,
  type AudioClip,
  type Bar,
  type BarRange,
  type Beat,
  type MidiClip,
  type Project,
  type ProjectPatch,
  type Section,
  type Selection,
  type SongPiece,
  type Track,
} from "./types";

type ArrangeBarsPatch = Extract<ProjectPatch, { type: "arrangeBars" }>;
type CreateId = (kind: string) => string;

/** Bars of the old song and where they go. */
interface PlacedPiece extends BarRange {
  toBar: Bar;
  /** A section that was cut here stays in two parts. */
  splitsSection: boolean;
  isCopy: boolean;
}

/** The same in beats. The last piece has no end, so that nothing past the project is lost. */
export interface PieceBeats {
  from: Beat;
  to: Beat;
  moveBy: Beat;
  isCopy: boolean;
}

export function insertBarsPieces(
  { lengthBars }: Pick<Project, "lengthBars">,
  { atBar, bars, splitsSection }: { atBar: Bar; bars: number; splitsSection?: boolean },
): SongPiece[] {
  return [
    { startBar: 0, endBar: atBar },
    { emptyBars: bars, splitsSection },
    { startBar: atBar, endBar: Math.max(lengthBars, atBar) },
  ];
}

export function deleteBarsPieces(
  { lengthBars }: Pick<Project, "lengthBars">,
  { startBar, endBar }: BarRange,
): SongPiece[] {
  return [
    { startBar: 0, endBar: startBar },
    { startBar: endBar, endBar: Math.max(lengthBars, endBar) },
  ];
}

/** The copies come right after the original, unless `toBar` names another bar line. */
export function duplicateBarsPieces(
  { lengthBars }: Pick<Project, "lengthBars">,
  { startBar, endBar }: BarRange,
  { toBar = endBar, copies = 1 }: { toBar?: Bar; copies?: number } = {},
): SongPiece[] {
  return [
    { startBar: 0, endBar: toBar },
    ...Array.from({ length: copies }, () => ({ startBar, endBar, isCopy: true })),
    { startBar: toBar, endBar: lengthBars },
  ];
}

/** `toBar` is a bar line of the song as it is now, outside the bars that move. */
export function moveBarsPieces(
  { lengthBars }: Pick<Project, "lengthBars">,
  { startBar, endBar }: BarRange,
  toBar: Bar,
): SongPiece[] {
  const [first, second] =
    toBar < startBar
      ? [{ startBar, endBar }, { startBar: toBar, endBar: startBar }]
      : [{ startBar: endBar, endBar: toBar }, { startBar, endBar }];
  const rest = Math.max(toBar, endBar);
  return [
    { startBar: 0, endBar: Math.min(toBar, startBar) },
    first,
    second,
    { startBar: rest, endBar: lengthBars },
  ];
}

/** Puts the song together again from pieces of itself, on every track at once. */
export function arrangeBars(project: Project, { pieces, idSeed }: ArrangeBarsPatch): Project {
  const { placed, lengthBars } = placePieces(pieces);
  const beats = piecesInBeats(project, placed);
  let created = 0;
  // The same patch has to give the same song each time it is applied.
  const createId: CreateId = (kind) => `${kind}-${idSeed}-${(created += 1)}`;

  const arrangeAutomation = (
    channel: Pick<AutomationChannel, "volume" | "pan" | "inserts" | "automation">,
  ) =>
    channel.automation.map((lane) =>
      arrangeLane(lane, automationBaseValue(channel, lane.target), beats, () => createId("ap")),
    );

  const tracks = project.tracks.map((track) => ({
    ...withClipsArranged(track, beats, createId),
    automation: arrangeAutomation(track),
  }));
  return {
    ...project,
    lengthBars: Math.max(1, lengthBars),
    barOrderId: idSeed,
    tracks,
    groups: project.groups.map((group) => ({ ...group, automation: arrangeAutomation(group) })),
    masterAutomation: arrangeAutomation(masterChannel(project)),
    sections: arrangeSections(project.sections, placed, () => createId("section")),
    selection: arrangeSelection(project.selection, pieces, tracks),
  };
}

/** Why a song can't become `arranged`: it has to fit in a project file and keep what is locked. */
export function arrangementProblem(project: Project, arranged: Project): string | null {
  if (arranged.lengthBars > MAX_PROJECT_BARS) {
    return `A song can have up to ${MAX_PROJECT_BARS} bars.`;
  }
  if (arranged.sections.length > MAX_PROJECT_SECTIONS) {
    return `A song can have up to ${MAX_PROJECT_SECTIONS} sections.`;
  }
  const full = arranged.tracks.find(({ clips }) => clips.length > MAX_CLIPS_PER_TRACK);
  if (full) return `“${full.name}” would get more than ${MAX_CLIPS_PER_TRACK} clips.`;
  const crowded = automationChannels(arranged).find(({ automation }) =>
    automation.some(({ points }) => points.length > MAX_AUTOMATION_POINTS_PER_LANE),
  );
  if (crowded) return `The automation of “${crowded.name}” would get too many points.`;
  const locked = lockedButChanged(project, arranged);
  return locked.length > 0
    ? `This would change what is locked: ${locked.map((name) => `“${name}”`).join(", ")}.`
    : null;
}

export function canArrangeBars(project: Project, pieces: readonly SongPiece[]): boolean {
  const arranged = arrangeBars(project, { type: "arrangeBars", pieces, idSeed: "check" });
  return arrangementProblem(project, arranged) === null;
}

/** Names of the locked clips and tracks that inserting bars here would move or cut. */
export function lockedAfterBar(project: Project, atBar: Bar): string[] {
  const pieces = insertBarsPieces(project, { atBar, bars: 1 });
  return lockedButChanged(
    project,
    arrangeBars(project, { type: "arrangeBars", pieces, idSeed: "check" }),
  );
}

function lockedButChanged(before: Project, after: Project): string[] {
  return before.tracks.flatMap((track, index) => {
    // Clips that stay as they were are still the same objects.
    const clips = new Set<AudioClip | MidiClip>(after.tracks[index]!.clips);
    const changed = track.clips.filter((clip) => !clips.has(clip));
    if (!track.locked) return changed.filter(({ locked }) => locked).map(({ name }) => name);
    return changed.length > 0 || clips.size > track.clips.length ? [track.name] : [];
  });
}

/**
 * Where a range goes, such as the loop. It stays put if its bars end up apart, and is null
 * if they are gone.
 */
export function arrangedRange(range: BarRange, pieces: readonly SongPiece[]): BarRange | null {
  const placed = placePieces(pieces).placed.filter(({ isCopy }) => !isCopy);
  const whole = placed.find(
    ({ startBar, endBar }) => startBar <= range.startBar && endBar >= range.endBar,
  );
  const parts = (whole ? [whole] : placed).flatMap((piece) => {
    const part = partInPiece(range, piece);
    return part ? [{ ...part, sourceBar: Math.max(range.startBar, piece.startBar) }] : [];
  });
  const [first] = parts;
  if (!first) return null;
  const inOrder = parts.every(
    ({ sourceBar }, index) => index === 0 || sourceBar > parts[index - 1]!.sourceBar,
  );
  return inOrder ? { startBar: first.startBar, endBar: parts.at(-1)!.endBar } : range;
}

function placePieces(pieces: readonly SongPiece[]): { placed: PlacedPiece[]; lengthBars: number } {
  const placed: PlacedPiece[] = [];
  let lengthBars = 0;
  let splitsSection = false;
  pieces.forEach((piece, index) => {
    if ("emptyBars" in piece) {
      lengthBars += piece.emptyBars;
      splitsSection = piece.splitsSection ?? false;
      return;
    }
    const { startBar, endBar, isCopy = false } = piece;
    const toBar = lengthBars;
    lengthBars += endBar - startBar;
    const previous = placed.at(-1);
    const carriesOn =
      previous?.endBar === startBar && previous.toBar + startBar - previous.startBar === toBar;
    if (previous && carriesOn) {
      previous.endBar = endBar;
      previous.isCopy &&= isCopy;
    } else if (endBar > startBar || index === pieces.length - 1) {
      placed.push({ startBar, endBar, toBar, splitsSection, isCopy });
    }
    splitsSection = false;
  });
  return { placed, lengthBars };
}

function piecesInBeats(project: Project, placed: readonly PlacedPiece[]): PieceBeats[] {
  const barLength = barBeats(project.timeSignature);
  return placed.map(({ startBar, endBar, toBar, isCopy }, index) => ({
    from: startBar * barLength,
    to:
      index === placed.length - 1 && endBar >= project.lengthBars
        ? Infinity
        : endBar * barLength,
    moveBy: (toBar - startBar) * barLength,
    isCopy,
  }));
}

function partInPiece(range: BarRange, piece: PlacedPiece): BarRange | null {
  const startBar = Math.max(range.startBar, piece.startBar);
  const endBar = Math.min(range.endBar, piece.endBar);
  if (endBar <= startBar) return null;
  const moveBy = piece.toBar - piece.startBar;
  return { startBar: startBar + moveBy, endBar: endBar + moveBy };
}

function withClipsArranged(track: Track, pieces: readonly PieceBeats[], createId: CreateId): Track {
  if (track.kind === "midi") {
    return {
      ...track,
      clips: track.clips.flatMap((clip) =>
        partsInPieces(pieces, (piece) => midiInPiece(clip, piece, createId)).map(
          ({ part, keepsId }) => (keepsId ? withId(part, clip.id) : midiCopy(part, createId)),
        ),
      ),
    };
  }
  return {
    ...track,
    clips: track.clips.flatMap((clip) =>
      partsInPieces(pieces, (piece) => audioInPiece(clip, piece, createId)).map(
        ({ part, keepsId }) => withId(part, keepsId ? clip.id : createId("clip")),
      ),
    ),
  };
}

/** The parts of one clip. The first that is not in a copy stays that clip. */
function partsInPieces<T>(pieces: readonly PieceBeats[], partsIn: (piece: PieceBeats) => T[]) {
  const parts = pieces.flatMap((piece) =>
    partsIn(piece).map((part) => ({ part, isCopy: piece.isCopy })),
  );
  const original = parts.findIndex(({ isCopy }) => !isCopy);
  return parts.map(({ part }, index) => ({ part, keepsId: index === original }));
}

function audioInPiece(clip: AudioClip, piece: PieceBeats, createId: CreateId): AudioClip[] {
  const createClipId = () => createId("clip");
  const split = splitAudioClipAtBeat(clip, piece.from, createClipId);
  const parts = split ? [split.right, ...(split.trailing ? [split.trailing] : [])] : [clip];
  return parts
    .filter((part) => startsInPiece(part, piece))
    .map((part) => splitAudioClipAtBeat(part, piece.to, createClipId)?.left ?? part)
    .map((part) => {
      const startBeat = movedStart(part, piece);
      return startBeat === part.startBeat ? part : { ...part, startBeat };
    });
}

function midiInPiece(clip: MidiClip, piece: PieceBeats, createId: CreateId): MidiClip[] {
  const ids = { createClipId: () => createId("clip"), createNoteId: () => createId("note") };
  const part = splitMidiClipAtBeat(clip, piece.from, ids)?.right ?? clip;
  if (!startsInPiece(part, piece)) return [];
  const kept = splitMidiClipAtBeat(part, piece.to, ids)?.left ?? part;
  const startBeat = movedStart(kept, piece);
  if (startBeat === kept.startBeat) return [kept];
  return [{ ...kept, startBeat, notes: shiftNotes(kept.notes, startBeat - kept.startBeat) }];
}

/** A clip that starts too shortly before a cut to be split there belongs after it. */
function startsInPiece({ startBeat }: Pick<AudioClip, "startBeat">, { from, to }: PieceBeats) {
  return (
    startBeat >= from - MIN_CLIP_DURATION_BEATS && startBeat < to - MIN_CLIP_DURATION_BEATS
  );
}

function movedStart({ startBeat }: Pick<AudioClip, "startBeat">, { moveBy }: PieceBeats): Beat {
  return Math.max(0, startBeat + moveBy);
}

function withId<T extends { id: string }>(item: T, id: string): T {
  return item.id === id ? item : { ...item, id };
}

function midiCopy(clip: MidiClip, createId: CreateId): MidiClip {
  const createNoteId = () => createId("note");
  return {
    ...clip,
    id: createId("clip"),
    notes: clip.notes.map((note) => ({ ...note, id: createNoteId() })),
    otherTakes: withNewTakeNoteIds(clip.otherTakes, createNoteId),
  };
}

function arrangeSections(
  sections: readonly Section[],
  placed: readonly PlacedPiece[],
  createId: () => string,
): Section[] {
  const sorted = sortedProjectSections(sections);
  const arranged: Section[] = [];
  const used = new Set<string>();
  placed.forEach((piece, index) => {
    const before = placed[index - 1];
    for (const section of sorted) {
      const part = partInPiece(section, piece);
      if (!part) continue;
      const cut = arranged.at(-1);
      // It also ends the piece before, so bars were only added or taken out inside it.
      const carriesOn =
        before !== undefined &&
        before.endBar <= piece.startBar &&
        section.startBar < before.endBar &&
        section.endBar > piece.startBar;
      if (cut && carriesOn && !piece.splitsSection) {
        arranged[arranged.length - 1] = { ...cut, endBar: part.endBar };
        continue;
      }
      const keepsId = !piece.isCopy && !used.has(section.id);
      arranged.push({ ...section, ...part, id: keepsId ? section.id : createId() });
      if (keepsId) used.add(section.id);
    }
  });
  return arranged;
}

function arrangeSelection(
  selection: Selection,
  pieces: readonly SongPiece[],
  tracks: readonly Track[],
): Selection {
  const clips = tracks.flatMap((track): (AudioClip | MidiClip)[] => [...track.clips]);
  const clipIds = new Set(clips.map(({ id }) => id));
  const noteIds = new Set(
    clips.flatMap((clip) => ("notes" in clip ? clip.notes.map(({ id }) => id) : [])),
  );
  return {
    ...selection,
    clipIds: selection.clipIds.filter((id) => clipIds.has(id)),
    noteIds: selection.noteIds.filter((id) => noteIds.has(id)),
    barRange: selection.barRange && arrangedRange(selection.barRange, pieces),
  };
}
