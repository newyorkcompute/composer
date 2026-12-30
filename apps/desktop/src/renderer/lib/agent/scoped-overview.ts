import {
  scopedOverviewSchema,
  type ScopedClipSummary,
  type ScopedMidiStats,
  type ScopedOverview,
  type ScopedSectionSummary,
} from "@composer/assistant/scoped-overview-schema";
import {
  barRangeToBeatRange,
  beatsToBars,
  computeOverlappingMidiClipStats,
  type AudioClip,
  type BarRange,
  type Beat,
  type MidiClip,
  type Project,
  type Track,
} from "@composer/song";

export const MAX_CLIP_SUMMARIES = 8;
export const MAX_SECTION_SUMMARIES = 4;
export const MAX_MIDI_STATS_NOTES = 4096;

interface EffectiveScope {
  kind: ScopedOverview["scopeKind"];
  barRange: BarRange | null;
  beatRange: { startBeat: Beat; endBeat: Beat } | null;
}

interface LocatedClip {
  track: Track;
  clip: AudioClip | MidiClip;
}

export function findClipOnProject(project: Project, clipId: string): LocatedClip | null {
  for (const track of project.tracks) {
    const clip = track.clips.find((candidate) => candidate.id === clipId);
    if (clip) {
      return { track, clip };
    }
  }
  return null;
}

/** The clips with these ids, in the same order. */
export function findClipsOnProject(
  project: Project,
  clipIds: readonly string[],
): LocatedClip[] {
  const wanted = new Set(clipIds);
  const found = new Map<string, LocatedClip>();
  for (const track of project.tracks) {
    for (const clip of track.clips) {
      // Takes the first, as `findClipOnProject` does, should an id be there twice.
      if (wanted.delete(clip.id)) found.set(clip.id, { track, clip });
    }
  }
  return clipIds.flatMap((clipId) => found.get(clipId) ?? []);
}

function clipOverlapsBeatRange(
  clip: AudioClip | MidiClip,
  startBeat: Beat,
  endBeat: Beat,
): boolean {
  const clipEnd = clip.startBeat + clip.durationBeats;
  return clip.startBeat < endBeat && clipEnd > startBeat;
}

function beatRangeToBarRange(
  startBeat: Beat,
  endBeat: Beat,
  timeSignature: Project["timeSignature"],
): BarRange {
  const startBar = Math.max(0, Math.floor(beatsToBars(startBeat, timeSignature)));
  const endBar = Math.max(startBar + 1, Math.ceil(beatsToBars(endBeat, timeSignature)));
  return { startBar, endBar };
}

function emptyMidiStats(): ScopedMidiStats {
  return {
    noteCountInScope: 0,
    selectedNoteCount: 0,
    pitchMin: null,
    pitchMax: null,
    velocityMin: null,
    velocityMax: null,
    velocityAvg: null,
    truncated: false,
  };
}

function resolveEffectiveScope(project: Project): EffectiveScope {
  const selectionBarRange = project.selection.barRange;
  if (selectionBarRange) {
    const { startBeat, endBeat } = barRangeToBeatRange(
      selectionBarRange.startBar,
      selectionBarRange.endBar,
      project.timeSignature,
    );
    return {
      kind: "barRange",
      barRange: selectionBarRange,
      beatRange: { startBeat, endBeat },
    };
  }

  const selectedClipIds = project.selection.clipIds;
  if (selectedClipIds.length > 0) {
    let startBeat = Infinity;
    let endBeat = -Infinity;
    for (const { clip } of findClipsOnProject(project, selectedClipIds)) {
      const clipEnd = clip.startBeat + clip.durationBeats;
      startBeat = Math.min(startBeat, clip.startBeat);
      endBeat = Math.max(endBeat, clipEnd);
    }
    if (Number.isFinite(startBeat) && endBeat > startBeat) {
      const barRange = beatRangeToBarRange(startBeat, endBeat, project.timeSignature);
      return {
        kind: "clipSpan",
        barRange,
        beatRange: { startBeat, endBeat },
      };
    }
  }

  return { kind: "fullProject", barRange: null, beatRange: null };
}

function computeScopeHasOverlap(project: Project, scope: EffectiveScope): boolean {
  if (!scope.beatRange) {
    return true;
  }
  const { startBeat, endBeat } = scope.beatRange;
  if (project.selection.clipIds.length === 0) {
    return true;
  }
  return findClipsOnProject(project, project.selection.clipIds).some(({ clip }) =>
    clipOverlapsBeatRange(clip, startBeat, endBeat),
  );
}

function computeMidiStats(
  clip: MidiClip,
  scopeStartBeat: Beat,
  scopeEndBeat: Beat,
  selectedNoteIds: ReadonlySet<string>,
): ScopedMidiStats {
  if (scopeEndBeat <= scopeStartBeat) {
    return emptyMidiStats();
  }

  const stats = computeOverlappingMidiClipStats(
    clip,
    scopeStartBeat,
    scopeEndBeat,
    selectedNoteIds,
    MAX_MIDI_STATS_NOTES,
  );

  return {
    noteCountInScope: stats.noteCountInScope,
    selectedNoteCount: stats.selectedNoteCount,
    pitchMin: stats.pitchMin,
    pitchMax: stats.pitchMax,
    velocityMin: stats.velocityMin,
    velocityMax: stats.velocityMax,
    velocityAvg:
      stats.noteCountInScope > 0
        ? Math.round(stats.velocitySum / stats.noteCountInScope)
        : null,
    truncated: stats.truncated,
  };
}

function clipPriority(
  { clip, track }: LocatedClip,
  scope: EffectiveScope,
  selectedClipIds: ReadonlySet<string>,
  selectedTrackIds: ReadonlySet<string>,
): number {
  if (selectedClipIds.has(clip.id)) {
    return 0;
  }
  if (selectedTrackIds.has(track.id)) {
    if (
      scope.beatRange &&
      clipOverlapsBeatRange(clip, scope.beatRange.startBeat, scope.beatRange.endBeat)
    ) {
      return 100;
    }
    return 150;
  }
  if (
    scope.beatRange &&
    clipOverlapsBeatRange(clip, scope.beatRange.startBeat, scope.beatRange.endBeat)
  ) {
    return 200;
  }
  if (scope.kind === "fullProject") {
    return 250;
  }
  return 400;
}

function buildClipSummary(
  located: LocatedClip,
  project: Project,
  scope: EffectiveScope,
  selectedClipIds: ReadonlySet<string>,
  selectedNoteIds: ReadonlySet<string>,
): ScopedClipSummary {
  const { track, clip } = located;
  const clipEnd = clip.startBeat + clip.durationBeats;

  let overlapStartBeat = scope.beatRange
    ? Math.max(clip.startBeat, scope.beatRange.startBeat)
    : clip.startBeat;
  let overlapEndBeat = scope.beatRange
    ? Math.min(clipEnd, scope.beatRange.endBeat)
    : clipEnd;

  const scopeHasOverlap = overlapEndBeat > overlapStartBeat;
  if (!scopeHasOverlap && scope.beatRange) {
    overlapStartBeat = scope.beatRange.startBeat;
    overlapEndBeat = scope.beatRange.startBeat;
  }

  const overlapBarRange =
    scopeHasOverlap && overlapEndBeat > overlapStartBeat
      ? beatRangeToBarRange(overlapStartBeat, overlapEndBeat, project.timeSignature)
      : null;

  const midiStats =
    track.kind === "midi"
      ? computeMidiStats(
          clip as MidiClip,
          scopeHasOverlap && scope.beatRange ? scope.beatRange.startBeat : overlapStartBeat,
          scopeHasOverlap && scope.beatRange ? scope.beatRange.endBeat : overlapEndBeat,
          selectedNoteIds,
        )
      : null;

  return {
    clipId: clip.id,
    name: clip.name,
    kind: track.kind,
    trackId: track.id,
    trackName: track.name,
    startBeat: clip.startBeat,
    endBeat: clipEnd,
    durationBeats: clip.durationBeats,
    overlapStartBeat,
    overlapEndBeat,
    overlapBarRange,
    scopeHasOverlap,
    selected: selectedClipIds.has(clip.id),
    midiStats,
  };
}

function buildSectionSummaries(
  project: Project,
  scope: EffectiveScope,
): { sections: ScopedSectionSummary[]; truncated: boolean } {
  const candidates = project.sections
    .map((section) => {
      if (!scope.barRange) {
        return { section, exactMatch: false, overlapSize: 0 };
      }
      const overlaps =
        section.startBar < scope.barRange.endBar &&
        section.endBar > scope.barRange.startBar;
      if (!overlaps) return null;
      const overlapStart = Math.max(section.startBar, scope.barRange.startBar);
      const overlapEnd = Math.min(section.endBar, scope.barRange.endBar);
      const overlapSize = overlapEnd - overlapStart;
      const exactMatch =
        section.startBar === scope.barRange.startBar &&
        section.endBar === scope.barRange.endBar;
      return { section, exactMatch, overlapSize };
    })
    .filter(
      (
        entry,
      ): entry is {
        section: Project["sections"][number];
        exactMatch: boolean;
        overlapSize: number;
      } => entry != null,
    )
    .sort((a, b) => {
      if (a.exactMatch !== b.exactMatch) {
        return a.exactMatch ? -1 : 1;
      }
      if (b.overlapSize !== a.overlapSize) {
        return b.overlapSize - a.overlapSize;
      }
      return (
        a.section.startBar - b.section.startBar ||
        a.section.name.localeCompare(b.section.name)
      );
    });

  const truncated = candidates.length > MAX_SECTION_SUMMARIES;
  const sections = candidates.slice(0, MAX_SECTION_SUMMARIES).map(({ section }) => ({
    sectionId: section.id,
    name: section.name,
    startBar: section.startBar,
    endBar: section.endBar,
  }));

  return { sections, truncated };
}

export function buildScopedOverview(project: Project): ScopedOverview {
  const scope = resolveEffectiveScope(project);
  const scopeHasOverlap = computeScopeHasOverlap(project, scope);
  const selectedClipIds = new Set(project.selection.clipIds);
  const selectedTrackIds = new Set(project.selection.trackIds);
  const selectedNoteIds = new Set(project.selection.noteIds);

  const allClips: LocatedClip[] = [];
  for (const track of project.tracks) {
    for (const clip of track.clips) {
      const isSelected = selectedClipIds.has(clip.id);
      if (scope.beatRange) {
        if (
          !isSelected &&
          !clipOverlapsBeatRange(clip, scope.beatRange.startBeat, scope.beatRange.endBeat)
        ) {
          continue;
        }
      }
      allClips.push({ track, clip });
    }
  }

  const ranked = allClips
    .map((located) => ({
      located,
      priority: clipPriority(located, scope, selectedClipIds, selectedTrackIds),
    }))
    .sort(
      (a, b) =>
        a.priority - b.priority ||
        a.located.clip.startBeat - b.located.clip.startBeat ||
        a.located.clip.name.localeCompare(b.located.clip.name),
    );

  const clipSummariesTruncated = ranked.length > MAX_CLIP_SUMMARIES;
  const clipSummaries = ranked
    .slice(0, MAX_CLIP_SUMMARIES)
    .map(({ located }) =>
      buildClipSummary(located, project, scope, selectedClipIds, selectedNoteIds),
    );

  const { sections, truncated: sectionSummariesTruncated } = buildSectionSummaries(
    project,
    scope,
  );

  return scopedOverviewSchema.parse({
    scopeKind: scope.kind,
    scopeHasOverlap,
    barRange: scope.barRange,
    beatRange: scope.beatRange,
    clipSummaries,
    clipSummariesTruncated,
    sectionSummaries: sections,
    sectionSummariesTruncated,
  });
}

export { resolveEffectiveScope, clipOverlapsBeatRange, beatRangeToBarRange };
