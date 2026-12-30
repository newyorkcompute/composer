import { barBeats, timeSignatureLabel } from "@composer/song/time-signature";
import { sampleOnKeys, samplesOnPads, type AudioClip, type BarRange, type MidiClip, type MidiTrack, type Project } from "@composer/song";
import { sortedProjectSections } from "@composer/song/section-edit";
import { resolveTrackInstrumentId, type InstrumentId } from "@composer/song/instruments";
import { clipLevels } from "@/lib/agent/chat-tools-clip-levels";
import { buildScopedOverview } from "@/lib/agent/scoped-overview";
import {
  effectChannel,
  groupChannel,
  masterChannel,
  summarizeMix,
  trackChannel,
  type ChannelMixSummary,
} from "@/lib/agent/mix-channel";
import { buildScopeFingerprint } from "@composer/desktop/shared/scope-fingerprint";
import {
  MAX_OVERVIEW_SELECTION_CLIP_IDS,
  MAX_OVERVIEW_SELECTION_NOTE_IDS,
  MAX_OVERVIEW_SELECTION_TRACK_IDS,
} from "@composer/assistant/agent-bounds";
import {
  scopedOverviewSchema,
  type ScopedOverview,
} from "@composer/assistant/scoped-overview-schema";

export const OVERVIEW_MAX_TRACKS = 64;
export const OVERVIEW_MAX_CLIPS_PER_TRACK = 16;
const OVERVIEW_MAX_SECTIONS = 64;

export interface OverviewClipSummary {
  id: string;
  name: string;
  startBeat: number;
  durationBeats: number;
  selected: boolean;
  /** Only on an audio clip whose volume or fades were changed. */
  levels?: ReturnType<typeof clipLevels>;
}

export interface OverviewTrackSummary {
  id: string;
  name: string;
  kind: "midi" | "audio";
  /** What plays its notes, on a MIDI track. */
  instrument?: InstrumentId;
  /** Plays them instead of the instrument, where it can. */
  plugin?: string;
  /** The user's own recording that plays every note instead of the instrument. */
  ownSample?: string;
  /** The user's own recordings in place of some drums of a drum kit. */
  ownDrums?: { pitch: number; name: string }[];
  mute: boolean;
  solo: boolean;
  /** The group it plays through. */
  groupId?: string;
  mix: ChannelMixSummary;
  selected: boolean;
  clipCount: number;
  clipsTruncated: boolean;
  clips: OverviewClipSummary[];
}

function sampleNames(track: MidiTrack): Pick<OverviewTrackSummary, "ownSample" | "ownDrums"> {
  const onPads = samplesOnPads(track);
  return {
    ownSample: sampleOnKeys(track)?.name,
    ...(onPads.length > 0 && { ownDrums: onPads.map(({ pitch, name }) => ({ pitch, name })) }),
  };
}

function changedLevels(
  clip: AudioClip | MidiClip,
  timeSignature: Project["timeSignature"],
): Pick<OverviewClipSummary, "levels"> {
  if ("notes" in clip) return {};
  const levels = clipLevels(clip, barBeats(timeSignature));
  return Object.values(levels).some((level) => level !== 0) ? { levels } : {};
}

export interface ProjectOverviewResult {
  name: string;
  tempo: number;
  key: string;
  scale: string;
  timeSignature: string;
  lengthBars: number;
  scopeFingerprint: string;
  scopedOverview: ScopedOverview;
  tracks: OverviewTrackSummary[];
  tracksTruncated: boolean;
  groups: Array<{ id: string; name: string; mute: boolean; solo: boolean; mix: ChannelMixSummary }>;
  sharedEffects: Array<{ id: string; name: string; mute: boolean; mix: ChannelMixSummary }>;
  /** The mix of the whole song. */
  master: ChannelMixSummary;
  sections: Array<{
    id: string;
    name: string;
    startBar: number;
    endBar: number;
  }>;
  sectionsTruncated: boolean;
  selection: {
    trackIds: string[];
    clipIds: string[];
    noteIds: string[];
    barRange: BarRange | null;
    trackIdsTruncated: boolean;
    clipIdsTruncated: boolean;
    noteIdsTruncated: boolean;
  };
}

function clipOverlapsBarRange(
  clipStartBeat: number,
  clipDurationBeats: number,
  barRange: BarRange,
  timeSignature: Project["timeSignature"],
): boolean {
  const clipEnd = clipStartBeat + clipDurationBeats;
  const { startBeat, endBeat } = {
    startBeat: barRange.startBar * barBeats(timeSignature),
    endBeat: barRange.endBar * barBeats(timeSignature),
  };
  return clipStartBeat < endBeat && clipEnd > startBeat;
}

function clipPriorityForOverview(
  clipId: string,
  trackId: string,
  clipStartBeat: number,
  clipDurationBeats: number,
  project: Project,
  scopedBarRange: BarRange | null,
  selectedClipIds: ReadonlySet<string>,
  selectedTrackIds: ReadonlySet<string>,
): number {
  if (selectedClipIds.has(clipId)) return 0;
  if (selectedTrackIds.has(trackId)) {
    if (
      scopedBarRange &&
      clipOverlapsBarRange(clipStartBeat, clipDurationBeats, scopedBarRange, project.timeSignature)
    ) {
      return 100;
    }
    return 150;
  }
  if (
    scopedBarRange &&
    clipOverlapsBarRange(clipStartBeat, clipDurationBeats, scopedBarRange, project.timeSignature)
  ) {
    return 200;
  }
  return 300;
}

function trackPriorityTuple(
  track: Project["tracks"][number],
  project: Project,
  scopedBarRange: BarRange | null,
  index: number,
  selectedClipIds: ReadonlySet<string>,
): [number, number, number] {
  const selectedIndex = project.selection.trackIds.indexOf(track.id);
  if (selectedIndex >= 0) return [0, selectedIndex, index];

  if (track.clips.some((clip) => selectedClipIds.has(clip.id))) {
    return [1, 0, index];
  }

  if (
    scopedBarRange != null &&
    track.clips.some((clip) =>
      clipOverlapsBarRange(
        clip.startBeat,
        clip.durationBeats,
        scopedBarRange,
        project.timeSignature,
      ),
    )
  ) {
    return [2, 0, index];
  }

  return [3, 0, index];
}

function comparePriority(
  a: [number, number, number],
  b: [number, number, number],
): number {
  return a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
}

function capSelectionIds(ids: readonly string[], max: number): {
  ids: string[];
  truncated: boolean;
} {
  return {
    ids: [...ids].slice(0, max),
    truncated: ids.length > max,
  };
}

export function buildProjectOverview(project: Project): ProjectOverviewResult {
  const scopedOverview = buildScopedOverview(project);
  const scopeFingerprint = buildScopeFingerprint({
    trackIds: project.selection.trackIds,
    clipIds: project.selection.clipIds,
    noteIds: project.selection.noteIds,
    barRange: project.selection.barRange,
  });

  const scopedBarRange = scopedOverview.barRange;
  const selectedTrackIds = new Set(project.selection.trackIds);
  const selectedClipIds = new Set(project.selection.clipIds);

  const rankedTracks = project.tracks
    .map((track, index) => ({
      track,
      priority: trackPriorityTuple(track, project, scopedBarRange, index, selectedClipIds),
    }))
    .sort(
      (a, b) =>
        comparePriority(a.priority, b.priority) ||
        a.track.name.localeCompare(b.track.name),
    );

  const tracksTruncated = rankedTracks.length > OVERVIEW_MAX_TRACKS;
  const tracks = rankedTracks.slice(0, OVERVIEW_MAX_TRACKS).map(({ track }) => {
    const rankedClips = track.clips
      .map((clip) => ({
        clip,
        priority: clipPriorityForOverview(
          clip.id,
          track.id,
          clip.startBeat,
          clip.durationBeats,
          project,
          scopedBarRange,
          selectedClipIds,
          selectedTrackIds,
        ),
      }))
      .sort(
        (a, b) =>
          a.priority - b.priority ||
          a.clip.startBeat - b.clip.startBeat ||
          a.clip.name.localeCompare(b.clip.name),
      );

    const clipsTruncated = rankedClips.length > OVERVIEW_MAX_CLIPS_PER_TRACK;
    const clips = rankedClips.slice(0, OVERVIEW_MAX_CLIPS_PER_TRACK).map(({ clip }) => ({
      id: clip.id,
      name: clip.name,
      startBeat: clip.startBeat,
      durationBeats: clip.durationBeats,
      selected: selectedClipIds.has(clip.id),
      ...changedLevels(clip, project.timeSignature),
    }));

    return {
      id: track.id,
      name: track.name,
      kind: track.kind,
      ...(track.kind === "midi" && {
        instrument: resolveTrackInstrumentId(track),
        plugin: track.plugin?.name,
        ...sampleNames(track),
      }),
      mute: track.mute,
      solo: track.solo,
      groupId: track.groupId,
      mix: summarizeMix(trackChannel(track), project.timeSignature),
      selected: selectedTrackIds.has(track.id),
      clipCount: track.clips.length,
      clipsTruncated,
      clips,
    };
  });

  // All of them, also when only some are in the selection: "the chorus" can be anywhere.
  const sections = sortedProjectSections(project.sections)
    .slice(0, OVERVIEW_MAX_SECTIONS)
    .map(({ id, name, startBar, endBar }) => ({ id, name, startBar, endBar }));

  const cappedTrackIds = capSelectionIds(
    project.selection.trackIds,
    MAX_OVERVIEW_SELECTION_TRACK_IDS,
  );
  const cappedClipIds = capSelectionIds(
    project.selection.clipIds,
    MAX_OVERVIEW_SELECTION_CLIP_IDS,
  );
  const cappedNoteIds = capSelectionIds(
    project.selection.noteIds,
    MAX_OVERVIEW_SELECTION_NOTE_IDS,
  );

  return {
    name: project.name,
    tempo: project.tempo,
    key: project.key,
    scale: project.scale,
    timeSignature: timeSignatureLabel(project.timeSignature),
    lengthBars: project.lengthBars,
    scopeFingerprint,
    scopedOverview: scopedOverviewSchema.parse(scopedOverview),
    tracks,
    tracksTruncated,
    groups: project.groups.map((group) => ({
      id: group.id,
      name: group.name,
      mute: group.mute,
      solo: group.solo,
      mix: summarizeMix(groupChannel(group), project.timeSignature),
    })),
    sharedEffects: project.sharedEffects.map((effect) => ({
      id: effect.id,
      name: effect.name,
      mute: effect.mute,
      mix: summarizeMix(effectChannel(effect), project.timeSignature),
    })),
    master: summarizeMix(masterChannel(project), project.timeSignature),
    sections,
    sectionsTruncated: project.sections.length > OVERVIEW_MAX_SECTIONS,
    selection: {
      trackIds: cappedTrackIds.ids,
      clipIds: cappedClipIds.ids,
      noteIds: cappedNoteIds.ids,
      barRange: project.selection.barRange,
      trackIdsTruncated: cappedTrackIds.truncated,
      clipIdsTruncated: cappedClipIds.truncated,
      noteIdsTruncated: cappedNoteIds.truncated,
    },
  };
}
