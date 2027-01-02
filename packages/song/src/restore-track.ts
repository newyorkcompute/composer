import { holdsDrums } from "./change-key";
import { withTempo } from "./change-tempo";
import { MAX_CLIP_TAKES } from "./clip-take-assets";
import { clipTakes } from "./clip-takes";
import { isMidiClipLooping } from "./clip-loop";
import { midiClipTakes } from "./midi-clip-takes";
import { MAX_PROJECT_TRACKS } from "./project-file";
import { isSameData } from "./same-data";
import { barBeats } from "./time-signature";
import type { AudioClip, MidiClip, Project, Selection, Track, TrackId } from "./types";

type Clip = AudioClip | MidiClip;

/** Why a track can't return to how it was. */
export type RestoreTrackProblem =
  | "missing"
  | "unchanged"
  | "locked"
  | "bars-moved"
  | "clips-moved"
  | "too-many-tracks";

export type RestoreTrackResult =
  | {
      project: Project;
      /** The song changed key since, and the track comes back with the pitches it had. */
      isInOldKey: boolean;
    }
  | { problem: RestoreTrackProblem };

const EPSILON = 1e-6;

const clipsOf = (track: Track): readonly Clip[] => track.clips;

const clipIdsOf = (tracks: readonly Track[]) =>
  new Set(tracks.flatMap((track) => clipsOf(track).map(({ id }) => id)));

/**
 * The song with one track as it was in `then`, an older version of it, and the rest as it is now.
 * A track that was deleted since comes back where it was. Takes that were made since stay with
 * their clips, because they can have cost money.
 */
export function restoreTrack(now: Project, then: Project, trackId: TrackId): RestoreTrackResult {
  const old = then.tracks.find(({ id }) => id === trackId);
  if (!old) return { problem: "missing" };
  const current = now.tracks.find(({ id }) => id === trackId);
  if (current && isSameData(current, old)) return { problem: "unchanged" };
  if (current && isLocked(current, old)) return { problem: "locked" };
  if (now.barOrderId !== then.barOrderId) return { problem: "bars-moved" };
  if (!current && now.tracks.length >= MAX_PROJECT_TRACKS) return { problem: "too-many-tracks" };

  const others = now.tracks.filter(({ id }) => id !== trackId);
  // The same clip would play twice, or be gone from the whole song.
  const elsewhereNow = clipIdsOf(others);
  const elsewhereThen = clipIdsOf(then.tracks.filter(({ id }) => id !== trackId));
  const hasClipsMoved =
    clipsOf(old).some(({ id }) => elsewhereNow.has(id)) ||
    (current && clipsOf(current).some(({ id }) => elsewhereThen.has(id)));
  if (hasClipsMoved) return { problem: "clips-moved" };

  const atTempo = withTempo(then, now.tempo).tracks.find(({ id }) => id === trackId)!;
  const restored = withNewerTakes(withoutGoneChannels(atTempo, now), current);
  // It may differ only by takes that stay, or by following the tempo.
  if (current && isSameData(restored, current)) return { problem: "unchanged" };
  const tracks = current
    ? now.tracks.map((track) => (track === current ? restored : track))
    : insertWhereItWas(now.tracks, restored, then.tracks);
  const endBeat = Math.max(
    0,
    ...clipsOf(restored).map(({ startBeat, durationBeats }) => startBeat + durationBeats),
  );
  const hasKeyChanged = now.key !== then.key || now.scale !== then.scale;
  return {
    project: {
      ...now,
      tracks,
      lengthBars: Math.max(
        now.lengthBars,
        Math.ceil(endBeat / barBeats(now.timeSignature) - EPSILON),
      ),
      selection: selectionWithin(now.selection, tracks),
    },
    isInOldKey: hasKeyChanged && restored.clips.length > 0 && !holdsDrums(restored),
  };
}

/** A locked clip that would stay as it is doesn't matter. */
function isLocked(current: Track, old: Track): boolean {
  if (current.locked) return true;
  const before = new Map(clipsOf(old).map((clip) => [clip.id, clip]));
  return clipsOf(current).some((clip) => clip.locked && !isSameData(clip, before.get(clip.id)));
}

/** Without the group and the shared effects that the song no longer has. */
function withoutGoneChannels(track: Track, { groups, sharedEffects }: Project): Track {
  const effectIds = new Set(sharedEffects.map(({ id }) => id));
  return {
    ...track,
    groupId: groups.some(({ id }) => id === track.groupId) ? track.groupId : undefined,
    sends:
      track.sends &&
      Object.fromEntries(Object.entries(track.sends).filter(([id]) => effectIds.has(id))),
  };
}

function withNewerTakes(restored: Track, current: Track | undefined): Track {
  if (restored.kind === "audio" && current?.kind === "audio") {
    const now = new Map(current.clips.map((clip) => [clip.id, clip]));
    return {
      ...restored,
      clips: restored.clips.map((clip) => {
        const later = now.get(clip.id);
        return later ? addNewerTakes(clip, clipTakes(clip), clipTakes(later)) : clip;
      }),
    };
  }
  if (restored.kind === "midi" && current?.kind === "midi") {
    const now = new Map(current.clips.map((clip) => [clip.id, clip]));
    return {
      ...restored,
      clips: restored.clips.map((clip) => {
        const later = now.get(clip.id);
        // A loop belongs to the whole clip and would cut takes that were written out since.
        if (!later || isMidiClipLooping(clip) || isMidiClipLooping(later)) return clip;
        return addNewerTakes(clip, midiClipTakes(clip), midiClipTakes(later));
      }),
    };
  }
  return restored;
}

function addNewerTakes<T extends { number: number }, C extends { otherTakes?: readonly T[] }>(
  clip: C,
  takes: readonly T[],
  laterTakes: readonly T[],
): C {
  const newest = Math.max(...takes.map(({ number }) => number));
  const newer = laterTakes
    .filter(({ number }) => number > newest)
    .slice(0, Math.max(0, MAX_CLIP_TAKES - takes.length));
  return newer.length > 0 ? { ...clip, otherTakes: [...(clip.otherTakes ?? []), ...newer] } : clip;
}

/** After the nearest track above it that is still there. */
function insertWhereItWas(
  tracks: readonly Track[],
  restored: Track,
  before: readonly Track[],
): Track[] {
  const place = before.findIndex(({ id }) => id === restored.id);
  const above = before
    .slice(0, place)
    .findLast(({ id }) => tracks.some((track) => track.id === id));
  const index = above ? tracks.findIndex(({ id }) => id === above.id) + 1 : 0;
  return tracks.toSpliced(index, 0, restored);
}

/** What is selected, without the clips and notes that went. */
function selectionWithin(selection: Selection, tracks: readonly Track[]): Selection {
  const clipIds = clipIdsOf(tracks);
  const isNoteSelected = new Set(selection.noteIds);
  const noteIds = new Set(
    isNoteSelected.size === 0
      ? []
      : tracks.flatMap((track) =>
          track.kind === "midi"
            ? track.clips.flatMap(({ notes }) =>
                notes.flatMap(({ id }) => (isNoteSelected.has(id) ? [id] : [])),
              )
            : [],
        ),
  );
  return {
    ...selection,
    clipIds: selection.clipIds.filter((id) => clipIds.has(id)),
    noteIds: selection.noteIds.filter((id) => noteIds.has(id)),
  };
}
