import type { MidiExcerptNote, MidiTrackExcerpt } from "@composer/desktop/shared/project-context-schema";
import { formatMidiExcerptForPrompt } from "@composer/desktop/shared/composer-midi-excerpt-format";
import {
  barRangeToBeatRange,
  materializeOverlappingMidiClipsNotes,
  type BarRange,
  type Beat,
  type MidiClip,
  type MidiNote,
  type MidiTrack,
  type Project,
} from "@composer/song";

export const MAX_EXCERPT_TRACKS = 16;
export const MAX_NOTES_PER_TRACK = 128;
export const CONTEXT_MAX_EXCERPT_TRACKS = 8;
export const CONTEXT_MAX_NOTES_PER_TRACK = 32;

const ACCOMPANIMENT_NAME_HINTS = ["bass", "chord", "pad", "lead", "melody", "hook", "drum"];

export interface MidiExcerptOptions {
  maxTracks?: number;
  maxNotesPerTrack?: number;
  clipId?: string;
  trackId?: string;
}

export interface MidiExcerptBuildResult {
  tracks: MidiTrackExcerpt[];
  tracksTruncated: boolean;
  notesTruncated: boolean;
}

function isHintTrack(track: MidiTrack): boolean {
  const name = track.name.toLowerCase();
  return ACCOMPANIMENT_NAME_HINTS.some((hint) => name.includes(hint));
}

function toExcerptNote(note: MidiNote): MidiExcerptNote {
  return {
    pitch: note.pitch,
    startBeat: note.startBeat,
    durationBeats: note.durationBeats,
    velocity: note.velocity,
  };
}

function clipOverlapsRange(clip: MidiClip, startBeat: Beat, endBeat: Beat): boolean {
  return clip.startBeat < endBeat && clip.startBeat + clip.durationBeats > startBeat;
}

function findNearestClip(
  clips: readonly MidiClip[],
  startBeat: Beat,
  endBeat: Beat,
): { clip: MidiClip; scope: "referenceBefore" | "referenceAfter" } | null {
  let before: MidiClip | null = null;
  let beforeEnd = -Infinity;
  let after: MidiClip | null = null;
  let afterStart = Infinity;

  for (const clip of clips) {
    const clipEnd = clip.startBeat + clip.durationBeats;
    if (clipEnd <= startBeat && clipEnd > beforeEnd) {
      before = clip;
      beforeEnd = clipEnd;
    }
    if (clip.startBeat >= endBeat && clip.startBeat < afterStart) {
      after = clip;
      afterStart = clip.startBeat;
    }
  }

  if (before && after) {
    const beforeDistance = startBeat - (before.startBeat + before.durationBeats);
    const afterDistance = after.startBeat - endBeat;
    return beforeDistance <= afterDistance
      ? { clip: before, scope: "referenceBefore" }
      : { clip: after, scope: "referenceAfter" };
  }
  if (before) return { clip: before, scope: "referenceBefore" };
  if (after) return { clip: after, scope: "referenceAfter" };
  return null;
}

function trackPriority(
  track: MidiTrack,
  selectedTrackIds: readonly string[],
  hasOverlap: boolean,
  index: number,
): [number, number, number] {
  const selectedIndex = selectedTrackIds.indexOf(track.id);
  if (selectedIndex >= 0) return [0, selectedIndex, index];

  const name = track.name.toLowerCase();
  for (let i = 0; i < ACCOMPANIMENT_NAME_HINTS.length; i++) {
    if (name.includes(ACCOMPANIMENT_NAME_HINTS[i])) return [1, i, index];
  }

  return hasOverlap ? [2, 0, index] : [3, 0, index];
}

function excerptForTrack(
  track: MidiTrack,
  startBeat: Beat,
  endBeat: Beat,
  isSelected: boolean,
  maxNotesPerTrack: number,
): { excerpt: MidiTrackExcerpt | null; notesTruncated: boolean } {
  const overlappingClips = track.clips.filter((clip) =>
    clipOverlapsRange(clip, startBeat, endBeat),
  );
  const materialized = materializeOverlappingMidiClipsNotes(
    overlappingClips,
    startBeat,
    endBeat,
    maxNotesPerTrack,
  );

  if (materialized.totalCount > 0) {
    return {
      excerpt: {
        id: track.id,
        name: track.name,
        scope: "inRange",
        notes: materialized.notes.map(toExcerptNote),
        notesTruncated: materialized.truncated,
        totalNotesInScope: materialized.totalCount,
      },
      notesTruncated: materialized.truncated,
    };
  }

  if (!isSelected && overlappingClips.length === 0 && track.clips.length === 0) {
    return { excerpt: null, notesTruncated: false };
  }

  const nearest = findNearestClip(track.clips, startBeat, endBeat);
  if (nearest && (isSelected || isHintTrack(track))) {
    const clipEnd = nearest.clip.startBeat + nearest.clip.durationBeats;
    const referenceMaterialized = materializeOverlappingMidiClipsNotes(
      [nearest.clip],
      nearest.clip.startBeat,
      clipEnd,
      maxNotesPerTrack,
    );
    return {
      excerpt: {
        id: track.id,
        name: track.name,
        scope: nearest.scope,
        notes: referenceMaterialized.notes.map(toExcerptNote),
        notesTruncated: referenceMaterialized.truncated,
        totalNotesInScope: referenceMaterialized.totalCount,
      },
      notesTruncated: referenceMaterialized.truncated,
    };
  }

  if (isSelected) {
    return {
      excerpt: {
        id: track.id,
        name: track.name,
        scope: "inRange",
        notes: [],
        notesTruncated: false,
        totalNotesInScope: 0,
      },
      notesTruncated: false,
    };
  }

  return { excerpt: null, notesTruncated: false };
}

export function buildMidiExcerptResult(
  project: Project,
  barRange: BarRange | null,
  options?: MidiExcerptOptions,
): MidiExcerptBuildResult {
  const maxTracks = options?.maxTracks ?? MAX_EXCERPT_TRACKS;
  const maxNotesPerTrack = options?.maxNotesPerTrack ?? MAX_NOTES_PER_TRACK;
  const filterClipId = options?.clipId;
  const filterTrackId = options?.trackId;

  const range = barRange ?? project.selection.barRange ?? { startBar: 0, endBar: 4 };
  const { startBeat, endBeat } = barRangeToBeatRange(
    range.startBar,
    range.endBar,
    project.timeSignature,
  );
  const selected = new Set(project.selection.trackIds);

  let midiTracks = project.tracks.filter((t): t is MidiTrack => t.kind === "midi");
  if (filterTrackId) {
    midiTracks = midiTracks.filter((track) => track.id === filterTrackId);
  }
  if (filterClipId) {
    const filtered: MidiTrack[] = [];
    for (const track of midiTracks) {
      const clips = track.clips.filter((clip) => clip.id === filterClipId);
      if (clips.length > 0) {
        filtered.push({ ...track, clips });
      }
    }
    midiTracks = filtered;
  }

  const ranked = midiTracks
    .map((track, index) => {
      const hasOverlap = track.clips.some((clip) => clipOverlapsRange(clip, startBeat, endBeat));
      return {
        track,
        priority: trackPriority(track, project.selection.trackIds, hasOverlap, index),
      };
    })
    .sort(
      (a, b) =>
        a.priority[0] - b.priority[0] ||
        a.priority[1] - b.priority[1] ||
        a.priority[2] - b.priority[2] ||
        a.track.name.localeCompare(b.track.name),
    );

  const eligible: MidiTrackExcerpt[] = [];

  for (const { track } of ranked) {
    const { excerpt } = excerptForTrack(
      track,
      startBeat,
      endBeat,
      // What was asked for by id always gets an answer, even without notes in these bars.
      selected.has(track.id) || filterTrackId !== undefined || filterClipId !== undefined,
      maxNotesPerTrack,
    );
    if (excerpt) {
      eligible.push(excerpt);
    }
  }

  const tracks = eligible.slice(0, maxTracks);
  const tracksTruncated = eligible.length > maxTracks;
  const notesTruncated = tracks.some((excerpt) => excerpt.notesTruncated);

  return {
    tracks,
    tracksTruncated,
    notesTruncated,
  };
}

export function buildMidiExcerpt(
  project: Project,
  barRange: BarRange | null,
  options?: MidiExcerptOptions,
): MidiTrackExcerpt[] {
  return buildMidiExcerptResult(project, barRange, options).tracks;
}

export { formatMidiExcerptForPrompt };
