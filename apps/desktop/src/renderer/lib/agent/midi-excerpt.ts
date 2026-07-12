import type { MidiExcerptNote, MidiTrackExcerpt } from "@/lib/agent/schema";
import {
  barRangeToBeatRange,
  expandedMidiClipNotes,
  notesInBeatRange,
  sortNotes,
  type BarRange,
  type Beat,
  type MidiClip,
  type MidiNote,
  type MidiTrack,
  type Project,
} from "@/lib/project";

export const MAX_EXCERPT_TRACKS = 16;
export const MAX_NOTES_PER_TRACK = 128;

const ACCOMPANIMENT_NAME_HINTS = ["bass", "chord", "pad", "lead", "melody", "hook", "drum"];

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

function capNotes(notes: readonly MidiNote[]): MidiExcerptNote[] {
  return sortNotes(notes)
    .slice(0, MAX_NOTES_PER_TRACK)
    .map(toExcerptNote);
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
): number {
  const selectedIndex = selectedTrackIds.indexOf(track.id);
  if (selectedIndex >= 0) return selectedIndex;

  const name = track.name.toLowerCase();
  for (let i = 0; i < ACCOMPANIMENT_NAME_HINTS.length; i++) {
    if (name.includes(ACCOMPANIMENT_NAME_HINTS[i])) return 100 + i;
  }

  return hasOverlap ? 200 : 300;
}

function excerptForTrack(
  track: MidiTrack,
  startBeat: Beat,
  endBeat: Beat,
  isSelected: boolean,
): MidiTrackExcerpt | null {
  const overlappingClips = track.clips.filter((clip) =>
    clipOverlapsRange(clip, startBeat, endBeat),
  );
  const inRangeNotes = overlappingClips.flatMap((clip) =>
    notesInBeatRange(expandedMidiClipNotes(clip), startBeat, endBeat),
  );

  if (inRangeNotes.length > 0) {
    return {
      id: track.id,
      name: track.name,
      scope: "inRange",
      notes: capNotes(inRangeNotes),
    };
  }

  if (!isSelected && overlappingClips.length === 0 && track.clips.length === 0) {
    return null;
  }

  const nearest = findNearestClip(track.clips, startBeat, endBeat);
  if (nearest && (isSelected || isHintTrack(track))) {
    return {
      id: track.id,
      name: track.name,
      scope: nearest.scope,
      notes: capNotes(expandedMidiClipNotes(nearest.clip)),
    };
  }

  if (isSelected) {
    return {
      id: track.id,
      name: track.name,
      scope: "inRange",
      notes: [],
    };
  }

  return null;
}

export function buildMidiExcerpt(
  project: Project,
  barRange: BarRange | null,
): MidiTrackExcerpt[] {
  const range = barRange ?? project.selection.barRange ?? { startBar: 0, endBar: 4 };
  const { startBeat, endBeat } = barRangeToBeatRange(
    range.startBar,
    range.endBar,
    project.timeSignature,
  );
  const selected = new Set(project.selection.trackIds);

  const midiTracks = project.tracks.filter((t): t is MidiTrack => t.kind === "midi");
  const ranked = midiTracks
    .map((track) => {
      const hasOverlap = track.clips.some((clip) => clipOverlapsRange(clip, startBeat, endBeat));
      return {
        track,
        priority: trackPriority(track, project.selection.trackIds, hasOverlap),
      };
    })
    .sort((a, b) => a.priority - b.priority || a.track.name.localeCompare(b.track.name));

  const excerpts: MidiTrackExcerpt[] = [];
  for (const { track } of ranked) {
    if (excerpts.length >= MAX_EXCERPT_TRACKS) break;
    const excerpt = excerptForTrack(track, startBeat, endBeat, selected.has(track.id));
    if (excerpt) {
      excerpts.push(excerpt);
    }
  }

  return excerpts;
}

export function formatMidiExcerptForPrompt(excerpts: readonly MidiTrackExcerpt[]): string {
  if (excerpts.length === 0) {
    return "MIDI excerpt: none in scope";
  }

  const lines = excerpts.map((track) => {
    const header = `[${track.id}] ${track.name} (${track.scope})`;
    if (track.notes.length === 0) {
      return `${header}: (no notes)`;
    }
    const noteLines = track.notes
      .map(
        (n) =>
          `  {p:${n.pitch}, s:${n.startBeat}, d:${n.durationBeats}, v:${n.velocity}}`,
      )
      .join("\n");
    return `${header}:\n${noteLines}`;
  });

  return ["MIDI excerpt (symbolic beats, no audio):", ...lines].join("\n");
}
