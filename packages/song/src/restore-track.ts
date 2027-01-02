import { holdsDrums } from "./change-key";
import { withTempo } from "./change-tempo";
import { MAX_CLIP_TAKES } from "./clip-take-assets";
import { clipTakes } from "./clip-takes";
import { isMidiClipLooping } from "./clip-loop";
import { midiClipTakes } from "./midi-clip-takes";
import { MAX_PROJECT_TRACKS } from "./project-file";
import { isSameData } from "./same-data";
import { barBeats } from "./time-signature";
import {
  MAX_PROJECT_BARS,
  type AudioClip,
  type MidiClip,
  type Project,
  type Selection,
  type Track,
  type TrackId,
} from "./types";

type Clip = AudioClip | MidiClip;

/** Why a track can't return to how it was. */
export type RestoreTrackProblem =
  | "missing"
  | "unchanged"
  | "locked"
  | "bars-moved"
  | "clips-moved"
  | "too-many-tracks"
  | "too-many-takes";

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
  const [atTempo] = withTempo({ ...then, tracks: [old] }, now.tempo).tracks;
  const restored = withNewerTakes(withoutGoneChannels(atTempo!, now), current);
  // Not compared with the old one, which can differ by only its tempo or the takes that stay.
  if (current && isSameData(restored, current)) return { problem: "unchanged" };
  if (current?.locked) return { problem: "locked" };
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

  if (current && changesLockedClip(current, restored)) return { problem: "locked" };
  if (clipsOf(restored).some((clip) => (clip.otherTakes?.length ?? 0) >= MAX_CLIP_TAKES)) {
    return { problem: "too-many-takes" };
  }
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
        Math.min(MAX_PROJECT_BARS, Math.ceil(endBeat / barBeats(now.timeSignature) - EPSILON)),
      ),
      selection: selectionWithin(now.selection, tracks),
    },
    isInOldKey: hasKeyChanged && restored.clips.length > 0 && !holdsDrums(restored),
  };
}

/** A locked clip that stays as it is doesn't matter. */
function changesLockedClip(current: Track, restored: Track): boolean {
  const after = new Map(clipsOf(restored).map((clip) => [clip.id, clip]));
  return clipsOf(current).some((clip) => clip.locked && !isSameData(clip, after.get(clip.id)));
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
        if (!later) return clip;
        const takes = clipTakes(clip);
        // By its file, because the number of a removed take is given out again.
        const files = new Set(takes.map(({ assetPath }) => assetPath));
        return addTakes(clip, takes, clipTakes(later).filter((take) => !files.has(take.assetPath)));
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
        const takes = midiClipTakes(clip);
        // Not by its notes, which can have been edited since. Takes from older versions have no id.
        const newest = takes.at(-1)!.number;
        const ids = new Set(takes.map(({ id }) => id));
        const newer = midiClipTakes(later).filter(({ id, number }) =>
          id ? !ids.has(id) : number > newest,
        );
        return addTakes(clip, takes, newer);
      }),
    };
  }
  return restored;
}

/** Each keeps its number, unless one of the clip's own takes has it. */
function addTakes<T extends { number: number }, C extends { otherTakes?: readonly T[] }>(
  clip: C,
  takes: readonly T[],
  newer: readonly T[],
): C {
  if (newer.length === 0) return clip;
  let last = takes.at(-1)!.number;
  const added = newer.map((take) => {
    last = Math.max(last + 1, take.number);
    return { ...take, number: last };
  });
  return { ...clip, otherTakes: [...(clip.otherTakes ?? []), ...added] };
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
