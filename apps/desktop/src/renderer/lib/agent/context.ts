import { timeSignatureLabel } from "@composer/song/time-signature";
import type { BarRange, Project } from "@composer/song";
import { songEndBeat } from "@composer/song/song-end";
import {
  composerProjectContextSchema,
  type ComposerProjectContext,
} from "@composer/assistant/project-context-schema";
import {
  buildMidiExcerptResult,
  CONTEXT_MAX_EXCERPT_TRACKS,
  CONTEXT_MAX_NOTES_PER_TRACK,
} from "@/lib/agent/midi-excerpt";
import { beatRangeToBarRange, buildScopedOverview } from "@/lib/agent/scoped-overview";
import { buildContextTrackSummaries } from "@/lib/agent/context-tracks";
import { buildScopeFingerprint } from "@composer/desktop/shared/scope-fingerprint";
import { MAX_AGENT_NAME_LENGTH, MAX_CONTEXT_PLUGINS } from "@composer/assistant/agent-bounds";
import { assertSerializedContextWithinBound } from "@composer/assistant/format-project-context";

function hasBuiltEffects({ tracks, groups, masterInserts }: Project): boolean {
  const inserts = [...tracks, ...(groups ?? [])].flatMap((channel) => channel.inserts);
  return [...inserts, ...masterInserts].some(({ type }) => type === "recipe");
}

function musicBarRange(project: Project): BarRange | undefined {
  const starts = project.tracks.flatMap(({ clips }) => clips.map(({ startBeat }) => startBeat));
  return starts.length > 0
    ? beatRangeToBarRange(Math.min(...starts), songEndBeat(project), project.timeSignature)
    : undefined;
}

export function buildCompactProjectContext(
  project: Project,
  {
    instruments,
    effects,
    playheadBeat,
  }: { instruments?: readonly string[]; effects?: readonly string[]; playheadBeat?: number } = {},
): ComposerProjectContext {
  const listed = (names: readonly string[] = []) =>
    names.filter((name) => name.length <= MAX_AGENT_NAME_LENGTH).slice(0, MAX_CONTEXT_PLUGINS);
  const plugins = listed(instruments);
  const effectPlugins = listed(effects);
  const barRange = project.selection.barRange;
  const scopedOverview = buildScopedOverview(project);
  const scopeFingerprint = buildScopeFingerprint({
    trackIds: project.selection.trackIds,
    clipIds: project.selection.clipIds,
    noteIds: project.selection.noteIds,
    barRange,
  });

  const {
    tracks,
    tracksTruncated,
    selectedTrackIds,
    selectedTracksTruncated,
  } = buildContextTrackSummaries(project, scopedOverview.barRange);

  const {
    tracks: midiExcerpt,
    tracksTruncated: midiExcerptTracksTruncated,
    notesTruncated: midiExcerptNotesTruncated,
  } = buildMidiExcerptResult(project, scopedOverview.barRange, {
    maxTracks: CONTEXT_MAX_EXCERPT_TRACKS,
    maxNotesPerTrack: CONTEXT_MAX_NOTES_PER_TRACK,
  });

  const context = composerProjectContextSchema.parse({
    name: project.name,
    tempo: project.tempo,
    timeSignature: timeSignatureLabel(project.timeSignature),
    key: project.key,
    scale: project.scale,
    barRange,
    lengthBars: project.lengthBars,
    musicBarRange: musicBarRange(project),
    selectedTrackIds,
    selectedTracksTruncated,
    tracks,
    tracksTruncated,
    scopeFingerprint,
    scopedOverview,
    midiExcerpt,
    midiExcerptTracksTruncated,
    midiExcerptNotesTruncated,
    ...(playheadBeat !== undefined && { playheadBeat }),
    ...(plugins.length > 0 && { plugins }),
    ...(effectPlugins.length > 0 && { effectPlugins }),
    ...(hasBuiltEffects(project) && { hasBuiltEffects: true }),
    hasRecordedKits: true,
  });

  assertSerializedContextWithinBound(context);
  return context;
}
