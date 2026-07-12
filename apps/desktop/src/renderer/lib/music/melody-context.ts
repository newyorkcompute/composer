import {
  barRangeToBeatRange,
  expandedMidiClipNotes,
  findMidiTrackByName,
  isMidiClipLooping,
  notesInBeatRange,
  type BarRange,
  type Beat,
  type MidiClip,
  type MidiNote,
  type MidiTrack,
  type Project,
} from "@/lib/project";

const BASS_NAME_HINTS = ["bass", "sub"];
const CHORD_NAME_HINTS = ["chord", "pad", "stab"];
const DRUM_NAME_HINTS = ["drum", "perc"];

export interface MelodySourceMaterial {
  sourceNotes: readonly MidiNote[];
  preserveNotes: readonly MidiNote[];
  referenceNotes: readonly MidiNote[];
}

export interface MelodyAccompaniment {
  bassNotes: readonly MidiNote[];
  chordNotes: readonly MidiNote[];
}

function isDrumTrack(track: MidiTrack): boolean {
  const name = track.name.toLowerCase();
  return DRUM_NAME_HINTS.some((hint) => name.includes(hint));
}

function isBassTrack(track: MidiTrack): boolean {
  const name = track.name.toLowerCase();
  return BASS_NAME_HINTS.some((hint) => name.includes(hint));
}

function isChordTrack(track: MidiTrack): boolean {
  const name = track.name.toLowerCase();
  return CHORD_NAME_HINTS.some((hint) => name.includes(hint));
}

function clipOverlapsRange(clip: MidiClip, startBeat: Beat, endBeat: Beat): boolean {
  return clip.startBeat < endBeat && clip.startBeat + clip.durationBeats > startBeat;
}

function findNearestClip(clips: readonly MidiClip[], startBeat: Beat, endBeat: Beat): MidiClip | null {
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
    return beforeDistance <= afterDistance ? before : after;
  }
  return before ?? after;
}

export function selectMelodySourceMaterial(
  project: Project,
  trackId: string,
  barRange: BarRange,
): MelodySourceMaterial {
  const { startBeat, endBeat } = barRangeToBeatRange(
    barRange.startBar,
    barRange.endBar,
    project.timeSignature,
  );
  const track = project.tracks.find((t) => t.id === trackId && t.kind === "midi");
  if (!track || track.kind !== "midi") {
    return { sourceNotes: [], preserveNotes: [], referenceNotes: [] };
  }

  const overlapping = track.clips
    .filter((clip) => clipOverlapsRange(clip, startBeat, endBeat))
    .sort((a, b) => a.startBeat - b.startBeat);

  if (overlapping.length > 0) {
    const clip = overlapping[0];
    const inRange = notesInBeatRange(clip.notes, startBeat, endBeat);
    return {
      sourceNotes: inRange,
      preserveNotes: inRange,
      referenceNotes: clip.notes,
    };
  }

  const nearest = findNearestClip(track.clips, startBeat, endBeat);
  return {
    sourceNotes: [],
    preserveNotes: [],
    referenceNotes: nearest?.notes ?? [],
  };
}

function collectTrackNotes(
  project: Project,
  matcher: (track: MidiTrack) => boolean,
  startBeat: Beat,
  endBeat: Beat,
): MidiNote[] {
  const notes: MidiNote[] = [];
  for (const track of project.tracks) {
    if (track.kind !== "midi" || !matcher(track)) continue;
    for (const clip of track.clips) {
      if (!clipOverlapsRange(clip, startBeat, endBeat)) continue;
      notes.push(...notesInBeatRange(clip.notes, startBeat, endBeat));
    }
  }
  return notes;
}

function fallbackAccompanimentTracks(project: Project): {
  bass: MidiTrack[];
  chords: MidiTrack[];
} {
  const midiTracks = project.tracks.filter((t): t is MidiTrack => t.kind === "midi" && !isDrumTrack(t));
  const bass = midiTracks.filter(isBassTrack);
  const chords = midiTracks.filter(isChordTrack);
  if (bass.length > 0 && chords.length > 0) {
    return { bass, chords };
  }
  const nonDrum = midiTracks.filter((t) => !isBassTrack(t) && !isChordTrack(t));
  return {
    bass: bass.length > 0 ? bass : midiTracks.slice(0, 1),
    chords: chords.length > 0 ? chords : nonDrum.slice(0, 1),
  };
}

/** Repeat a sparse accompaniment pattern across the target beat range. */
export function expandNotesToBeatRange(
  notes: readonly MidiNote[],
  patternStart: Beat,
  patternEnd: Beat,
  rangeStart: Beat,
  rangeEnd: Beat,
): MidiNote[] {
  if (notes.length === 0 || patternEnd <= patternStart) return [];

  const patternLength = patternEnd - patternStart;
  const expanded: MidiNote[] = [];

  for (let offset = 0; patternStart + offset < rangeEnd; offset += patternLength) {
    for (const note of notes) {
      const shiftedStart = note.startBeat + offset;
      if (shiftedStart >= rangeEnd) continue;
      if (shiftedStart + note.durationBeats <= rangeStart + offset && shiftedStart < rangeStart) {
        continue;
      }
      if (shiftedStart < rangeStart && shiftedStart + note.durationBeats <= rangeStart) {
        continue;
      }
      const startBeat = Math.max(shiftedStart, rangeStart);
      const endBeat = Math.min(shiftedStart + note.durationBeats, rangeEnd);
      if (endBeat <= startBeat) continue;
      expanded.push({
        ...note,
        id: `${note.id}-t${offset}`,
        startBeat,
        durationBeats: endBeat - startBeat,
      });
    }
  }

  return expanded.sort((a, b) => a.startBeat - b.startBeat || a.pitch - b.pitch);
}

function gatherTrackNotesWithExpansion(
  tracks: readonly MidiTrack[],
  startBeat: Beat,
  endBeat: Beat,
): MidiNote[] {
  const expandedDirect: MidiNote[] = [];
  for (const track of tracks) {
    for (const clip of track.clips) {
      if (!clipOverlapsRange(clip, startBeat, endBeat)) continue;
      if (isMidiClipLooping(clip)) {
        expandedDirect.push(
          ...notesInBeatRange(expandedMidiClipNotes(clip), startBeat, endBeat),
        );
      } else {
        const clipEnd = clip.startBeat + clip.durationBeats;
        const patternNotes = notesInBeatRange(clip.notes, clip.startBeat, clipEnd);
        expandedDirect.push(
          ...expandNotesToBeatRange(
            patternNotes,
            clip.startBeat,
            clipEnd,
            startBeat,
            endBeat,
          ),
        );
      }
    }
  }
  if (expandedDirect.length > 0) {
    return expandedDirect.sort(
      (a, b) => a.startBeat - b.startBeat || a.pitch - b.pitch,
    );
  }

  const expanded: MidiNote[] = [];
  for (const track of tracks) {
    const nearest = findNearestClip(track.clips, startBeat, endBeat);
    if (!nearest) continue;
    const clipEnd = nearest.startBeat + nearest.durationBeats;
    const inClip = notesInBeatRange(
      nearest.notes,
      nearest.startBeat,
      Math.min(clipEnd, endBeat),
    );
    expanded.push(
      ...expandNotesToBeatRange(inClip, nearest.startBeat, clipEnd, startBeat, endBeat),
    );
  }
  return expanded;
}

export function gatherMelodyAccompaniment(
  project: Project,
  barRange: BarRange,
): MelodyAccompaniment {
  const { startBeat, endBeat } = barRangeToBeatRange(
    barRange.startBar,
    barRange.endBar,
    project.timeSignature,
  );

  const namedBass = findMidiTrackByName(project, "Bass");
  const namedChords = findMidiTrackByName(project, "Chords");
  const fallbacks = fallbackAccompanimentTracks(project);

  const bassTracks = namedBass ? [namedBass] : fallbacks.bass;
  const chordTracks = namedChords ? [namedChords] : fallbacks.chords;

  let bassNotes = gatherTrackNotesWithExpansion(bassTracks, startBeat, endBeat);
  let chordNotes = gatherTrackNotesWithExpansion(chordTracks, startBeat, endBeat);

  if (bassNotes.length === 0) {
    bassNotes = collectTrackNotes(project, isBassTrack, startBeat, endBeat);
  }
  if (chordNotes.length === 0) {
    chordNotes = collectTrackNotes(project, isChordTrack, startBeat, endBeat);
  }

  return { bassNotes, chordNotes };
}
