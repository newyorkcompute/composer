import { MAX_CLIP_TAKES } from "@composer/song/clip-take-assets";
import { alignAtNaturalSpeed } from "@composer/song/audio-clip-alignment";
import type { CycleBeatRange } from "@/lib/audio/playback-cycle";
import {
  activeTakeFit,
  addClipTake,
  addMidiClipTake,
  clipTakes,
  isReversedOrRepitched,
  selectClipTake,
  selectMidiClipTake,
  takeChoice,
  type AudioClip,
  type ClipId,
  type MidiClip,
  type MidiNote,
  type Project,
  type ProjectPatch,
  type Selection,
  type TrackId,
} from "@composer/song";
import {
  buildRecordedAudioApply,
  buildRecordedMidiApply,
  type RecordedFile,
} from "./record-apply";

const EPSILON = 1e-6;

export interface RecordedTakesInput {
  committed: Project;
  cycle: CycleBeatRange;
  /** Which of the new takes to play. */
  playIndex: number;
  /** The clip from `findClipToRetake`, which gets the new takes. */
  retakenClipId: ClipId | null;
  selection: Selection;
  preferTrackId?: TrackId;
}

export interface RecordedTakesApply {
  patches: ProjectPatch[];
  selection: Selection;
}

/**
 * The clip that recording this cycle again adds takes to. Only while it still has takes to
 * choose from: once the user has kept one, a new recording is a new layer.
 */
export function findClipToRetake(
  project: Project,
  trackId: TrackId | undefined,
  cycle: CycleBeatRange | null,
): MidiClip | AudioClip | null {
  const track = project.tracks.find(({ id }) => id === trackId);
  if (!track || !cycle) return null;
  const clips: readonly (MidiClip | AudioClip)[] = track.clips;
  return clips.find((clip) => canRetake(clip, cycle)) ?? null;
}

function canRetake(clip: MidiClip | AudioClip, cycle: CycleBeatRange): boolean {
  const { numbers } = takeChoice(clip);
  return (
    numbers.length > 1 &&
    numbers.length < MAX_CLIP_TAKES &&
    !clip.locked &&
    Math.abs(clip.startBeat - cycle.startBeat) < EPSILON &&
    Math.abs(clip.startBeat + clip.durationBeats - cycle.endBeat) < EPSILON &&
    ("notes" in clip ? clip.loopLengthBeats === undefined : isRecorded(clip))
  );
}

function isRecorded(clip: AudioClip): boolean {
  return (
    !isReversedOrRepitched(clip) &&
    clip.loopLengthBeats === undefined &&
    clipTakes(clip).every((take) => !take.generationMetadata)
  );
}

/** How many more takes fit in the clip that would get them. */
export function takeRoom(project: Project, clipId: ClipId | null): number {
  const clip = project.tracks
    .flatMap((track): readonly (MidiClip | AudioClip)[] => track.clips)
    .find(({ id }) => id === clipId);
  return MAX_CLIP_TAKES - (clip ? takeChoice(clip).numbers.length : 0);
}

/** Put recorded passes, each as long as the cycle, in one clip as its takes. */
export function buildRecordedAudioTakes({
  imported,
  ...input
}: RecordedTakesInput & { imported: readonly RecordedFile[] }): RecordedTakesApply {
  const { committed, cycle, selection, preferTrackId } = input;
  const addTakes = (clip: AudioClip, files: readonly RecordedFile[]) =>
    files.reduce(
      (current, { assetPath, sourceSeconds }) =>
        addClipTake(current, {
          assetPath,
          gain: 1,
          // A clip recorded before clips had this plays all its takes at their own speed.
          alignment:
            clip.alignment && alignAtNaturalSpeed("stretch", sourceSeconds, committed.tempo),
          // Every file starts where the clip does.
          shiftBeats: activeTakeFit(current).shiftBeats - current.sourceOffsetBeats,
        }),
      clip,
    );
  // A clip that combines takes keeps the parts that were chosen so far.
  const playNewTake = (clip: AudioClip) =>
    clip.takeParts
      ? clip
      : selectClipTake(clip, newTakeNumber(clip, imported.length, input.playIndex));

  const retaken = findClip(input);
  if (retaken && !("notes" in retaken)) {
    const clip = playNewTake(addTakes(retaken, imported));
    return replaceClip({ type: "replaceAudioClip", trackId: clip.trackId, clipId: clip.id, clip }, input);
  }
  const [first, ...rest] = imported;
  if (!first) throw new Error("There are no takes to add.");
  const applied = buildRecordedAudioApply({
    committed,
    imported: first,
    startBeat: cycle.startBeat,
    durationBeats: cycle.endBeat - cycle.startBeat,
    selection,
    preferTrackId,
  });
  return {
    selection: applied.selection,
    patches: applied.patches.map((patch) =>
      patch.type === "addAudioClip"
        ? { ...patch, clip: playNewTake(addTakes(patch.clip, rest)) }
        : patch,
    ),
  };
}

/** Like `buildRecordedAudioTakes`, for the notes played in each pass. */
export function buildRecordedMidiTakes({
  takes,
  ...input
}: RecordedTakesInput & { takes: readonly (readonly MidiNote[])[] }): RecordedTakesApply {
  const { committed, cycle, selection, preferTrackId } = input;
  const addTakes = (clip: MidiClip, added: readonly (readonly MidiNote[])[]) =>
    added.reduce<MidiClip>(addMidiClipTake, clip);
  const playNewTake = (clip: MidiClip) =>
    selectMidiClipTake(clip, newTakeNumber(clip, takes.length, input.playIndex));

  const retaken = findClip(input);
  if (retaken && "notes" in retaken) {
    const clip = playNewTake(addTakes(retaken, takes));
    return replaceClip({ type: "replaceMidiClip", trackId: clip.trackId, clipId: clip.id, clip }, input);
  }
  const [first, ...rest] = takes;
  if (!first) throw new Error("There are no takes to add.");
  const applied = buildRecordedMidiApply({
    committed,
    notes: first,
    startBeat: cycle.startBeat,
    endBeat: cycle.endBeat,
    selection,
    preferTrackId,
  });
  return {
    selection: applied.selection,
    patches: applied.patches.map((patch) =>
      patch.type === "addMidiClip"
        ? { ...patch, clip: playNewTake(addTakes(patch.clip, rest)) }
        : patch,
    ),
  };
}

/** The clip to add to, unless it was changed or removed while recording. */
function findClip({
  committed,
  cycle,
  retakenClipId,
  preferTrackId,
}: RecordedTakesInput): MidiClip | AudioClip | null {
  const clip = findClipToRetake(committed, preferTrackId, cycle);
  return clip?.id === retakenClipId ? clip : null;
}

/** The new takes are the last ones of the clip. */
function newTakeNumber(clip: MidiClip | AudioClip, addedCount: number, index: number): number {
  return takeChoice(clip).numbers.slice(-addedCount)[index]!;
}

function replaceClip(
  patch: Extract<ProjectPatch, { type: "replaceAudioClip" | "replaceMidiClip" }>,
  { selection }: RecordedTakesInput,
): RecordedTakesApply {
  return {
    patches: [patch],
    selection: {
      ...selection,
      trackIds: [patch.trackId],
      clipIds: [patch.clipId],
      noteIds: [],
    },
  };
}
