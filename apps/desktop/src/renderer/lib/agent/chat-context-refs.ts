import type { AgentContextRef } from "../../../shared/agent-chat";
import { MAX_CONTEXT_REFS } from "@composer/desktop/shared/agent-bounds";
import { formatBarsLabel } from "@composer/desktop/shared/format-bars";
import type { AudioStemSeparationTarget } from "@/lib/music/audio-stem-separation-preview";
import type { AudioReferenceConditioningTarget } from "@/lib/music/audio-reference-conditioning-preview";
import {
  barRangeToBeatRange,
  beatsToBars,
  activeTakeFit,
  clipLyrics,
  clipTakes,
  type AudioClip,
  type BarRange,
  type Beat,
  type MidiClip,
  type Project,
  type Track,
} from "@/lib/project";
import { buildScopedOverview, resolveEffectiveScope } from "@/lib/agent/scoped-overview";

function findClipOnProject(
  project: Project,
  clipId: string,
): { track: Track; clip: AudioClip | MidiClip } | null {
  for (const track of project.tracks) {
    const clip = track.clips.find((c) => c.id === clipId);
    if (clip) {
      return { track, clip };
    }
  }
  return null;
}

/** What a clip was generated from, and its takes when there is a choice. */
function describeClipTakes(clip: AudioClip) {
  const takes = clipTakes(clip);
  const playingTake = activeTakeFit(clip).number;
  // The prompt of an edit, like "less busy", does not describe the music.
  const described = takes.findLast(
    ({ number, generationMetadata }) =>
      number <= playingTake &&
      generationMetadata?.prompt &&
      generationMetadata.generationMode !== "inpaint",
  );
  const generationPrompt =
    described?.generationMetadata?.prompt ?? clip.generationMetadata?.prompt;
  const lyrics = clipLyrics(clip);
  return {
    ...(generationPrompt ? { generationPrompt } : {}),
    ...(lyrics ? { lyrics } : {}),
    ...(takes.length > 1
      ? { playingTake, takeNumbers: takes.map(({ number }) => number) }
      : {}),
  };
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

function effectiveClipScope(
  project: Project,
  clip: AudioClip | MidiClip,
): {
  scopeStartBeat: Beat;
  scopeEndBeat: Beat;
  scopeBarRange?: BarRange;
  scopeHasOverlap: boolean;
} {
  const selectionBarRange = project.selection.barRange;
  const scope = resolveEffectiveScope(project);
  const clipEnd = clip.startBeat + clip.durationBeats;

  if (!scope.beatRange) {
    return {
      scopeStartBeat: clip.startBeat,
      scopeEndBeat: clipEnd,
      scopeBarRange: beatRangeToBarRange(clip.startBeat, clipEnd, project.timeSignature),
      scopeHasOverlap: true,
    };
  }

  const overlapStart = Math.max(clip.startBeat, scope.beatRange.startBeat);
  const overlapEnd = Math.min(clipEnd, scope.beatRange.endBeat);
  const scopeHasOverlap = overlapEnd > overlapStart;

  if (!scopeHasOverlap) {
    return {
      scopeStartBeat: scope.beatRange.startBeat,
      scopeEndBeat: scope.beatRange.startBeat,
      scopeBarRange: selectionBarRange ?? undefined,
      scopeHasOverlap: false,
    };
  }

  return {
    scopeStartBeat: overlapStart,
    scopeEndBeat: overlapEnd,
    scopeBarRange: beatRangeToBarRange(overlapStart, overlapEnd, project.timeSignature),
    scopeHasOverlap: true,
  };
}

function sectionNamesForBarRange(project: Project, barRange: BarRange): string[] {
  return project.sections
    .filter(
      (section) =>
        section.startBar < barRange.endBar && section.endBar > barRange.startBar,
    )
    .sort((a, b) => {
      const aExact =
        a.startBar === barRange.startBar && a.endBar === barRange.endBar ? 1 : 0;
      const bExact =
        b.startBar === barRange.startBar && b.endBar === barRange.endBar ? 1 : 0;
      if (bExact !== aExact) return bExact - aExact;
      const aOverlap =
        Math.min(a.endBar, barRange.endBar) - Math.max(a.startBar, barRange.startBar);
      const bOverlap =
        Math.min(b.endBar, barRange.endBar) - Math.max(b.startBar, barRange.startBar);
      return bOverlap - aOverlap;
    })
    .slice(0, 4)
    .map((section) => section.name);
}

export function chatContextRefKey(ref: AgentContextRef): string {
  switch (ref.kind) {
    case "barRange":
      return `barRange:${ref.startBar}-${ref.endBar}`;
    case "track":
      return `track:${ref.trackId}`;
    case "section":
      return `section:${ref.sectionId}`;
    case "audioClip":
      return `audioClip:${ref.clipId}`;
    case "midiClip":
      return `midiClip:${ref.clipId}`;
  }
}

interface ScoredRef {
  ref: AgentContextRef;
  priority: number;
  protected: boolean;
}

function addScoredRef(
  scored: ScoredRef[],
  seen: Set<string>,
  suppressedKeys: ReadonlySet<string> | undefined,
  ref: AgentContextRef,
  priority: number,
  protectedRef = false,
): void {
  const key = chatContextRefKey(ref);
  if (suppressedKeys?.has(key)) {
    return;
  }
  if (seen.has(key)) {
    if (protectedRef) {
      const index = scored.findIndex((entry) => chatContextRefKey(entry.ref) === key);
      if (index >= 0) {
        scored[index] = { ref, priority, protected: true };
      }
    }
    return;
  }
  seen.add(key);
  scored.push({ ref, priority, protected: protectedRef });
}

function finalizeContextRefs(scored: ScoredRef[]): AgentContextRef[] {
  const protectedRefs = scored.filter((entry) => entry.protected);
  const rest = scored
    .filter((entry) => !entry.protected)
    .sort((a, b) => a.priority - b.priority || chatContextRefKey(a.ref).localeCompare(chatContextRefKey(b.ref)));

  const budget = Math.max(0, MAX_CONTEXT_REFS - protectedRefs.length);
  return [...protectedRefs.map((entry) => entry.ref), ...rest.slice(0, budget).map((entry) => entry.ref)];
}

export function buildChatContextRefs(
  project: Project,
  options?: {
    audioTarget?: { trackId: string; barRange: { startBar: number; endBar: number } } | null;
    audioInpaintTarget?: {
      clipId: string;
      trackId: string;
      barRange: { startBar: number; endBar: number };
    } | null;
    audioReferenceConditioningTarget?: AudioReferenceConditioningTarget | null;
    audioStemSeparationTarget?: AudioStemSeparationTarget | null;
    suppressedKeys?: ReadonlySet<string>;
  },
): AgentContextRef[] {
  const scored: ScoredRef[] = [];
  const seen = new Set<string>();
  const suppressedKeys = options?.suppressedKeys;
  const scopedOverview = buildScopedOverview(project);
  const midiStatsByClipId = new Map(
    scopedOverview.clipSummaries.map((summary) => [summary.clipId, summary.midiStats]),
  );
  const selectionBarRange = project.selection.barRange;

  if (selectionBarRange) {
    const { startBeat, endBeat } = barRangeToBeatRange(
      selectionBarRange.startBar,
      selectionBarRange.endBar,
      project.timeSignature,
    );
    addScoredRef(scored, seen, suppressedKeys, {
      kind: "barRange",
      startBar: selectionBarRange.startBar,
      endBar: selectionBarRange.endBar,
      startBeat,
      endBeat,
      sectionNames: sectionNamesForBarRange(project, selectionBarRange),
    }, 10);
  }

  for (const clipId of project.selection.clipIds) {
    const located = findClipOnProject(project, clipId);
    if (!located) continue;
    const { track, clip } = located;
    const clipScope = effectiveClipScope(project, clip);
    const clipEnd = clip.startBeat + clip.durationBeats;
    if (track.kind === "audio") {
      const audioClip = clip as AudioClip;
      addScoredRef(scored, seen, suppressedKeys, {
        kind: "audioClip",
        clipId: audioClip.id,
        trackId: track.id,
        trackName: track.name,
        name: audioClip.name,
        clipStartBeat: clip.startBeat,
        clipEndBeat: clipEnd,
        scopeStartBeat: clipScope.scopeStartBeat,
        scopeEndBeat: clipScope.scopeEndBeat,
        scopeHasOverlap: clipScope.scopeHasOverlap,
        ...(clipScope.scopeBarRange ? { scopeBarRange: clipScope.scopeBarRange } : {}),
        ...(selectionBarRange && !clipScope.scopeHasOverlap
          ? { scopeBarRange: selectionBarRange }
          : {}),
        ...describeClipTakes(audioClip),
      }, 20);
    } else {
      const midiClip = clip as MidiClip;
      const midiStats = midiStatsByClipId.get(midiClip.id);
      addScoredRef(scored, seen, suppressedKeys, {
        kind: "midiClip",
        clipId: midiClip.id,
        trackId: track.id,
        trackName: track.name,
        name: midiClip.name,
        clipStartBeat: clip.startBeat,
        clipEndBeat: clipEnd,
        scopeStartBeat: clipScope.scopeStartBeat,
        scopeEndBeat: clipScope.scopeEndBeat,
        scopeHasOverlap: clipScope.scopeHasOverlap,
        ...(clipScope.scopeHasOverlap && clipScope.scopeBarRange
          ? { scopeBarRange: clipScope.scopeBarRange }
          : selectionBarRange
            ? { scopeBarRange: selectionBarRange }
            : {}),
        ...(midiStats
          ? {
              noteCountInScope: midiStats.noteCountInScope,
              selectedNoteCount: midiStats.selectedNoteCount,
            }
          : clipScope.scopeHasOverlap
            ? {}
            : { noteCountInScope: 0, selectedNoteCount: 0 }),
      }, 20);
    }
  }

  if (selectionBarRange) {
    for (const section of project.sections) {
      if (
        section.startBar === selectionBarRange.startBar &&
        section.endBar === selectionBarRange.endBar
      ) {
        addScoredRef(scored, seen, suppressedKeys, {
          kind: "section",
          sectionId: section.id,
          name: section.name,
          startBar: section.startBar,
          endBar: section.endBar,
        }, 30);
      }
    }
  }

  const tracksById = new Map(project.tracks.map((track) => [track.id, track]));
  for (const trackId of project.selection.trackIds) {
    const track = tracksById.get(trackId);
    if (!track) continue;
    addScoredRef(scored, seen, suppressedKeys, {
      kind: "track",
      trackId: track.id,
      name: track.name,
      trackKind: track.kind,
      ...(selectionBarRange ? { scopeBarRange: selectionBarRange } : {}),
    }, 40);
  }

  const audioInpaintTarget = options?.audioInpaintTarget;
  if (audioInpaintTarget) {
    const located = findClipOnProject(project, audioInpaintTarget.clipId);
    if (located && located.track.kind === "audio") {
      const audioClip = located.clip as AudioClip;
      const clipEnd = audioClip.startBeat + audioClip.durationBeats;
      const { startBeat, endBeat } = barRangeToBeatRange(
        audioInpaintTarget.barRange.startBar,
        audioInpaintTarget.barRange.endBar,
        project.timeSignature,
      );
      addScoredRef(scored, seen, suppressedKeys, {
        kind: "audioClip",
        clipId: audioClip.id,
        trackId: located.track.id,
        trackName: located.track.name,
        name: audioClip.name,
        clipStartBeat: audioClip.startBeat,
        clipEndBeat: clipEnd,
        scopeStartBeat: startBeat,
        scopeEndBeat: endBeat,
        scopeBarRange: audioInpaintTarget.barRange,
        scopeHasOverlap: true,
        ...describeClipTakes(audioClip),
      }, 0, true);
      addScoredRef(scored, seen, suppressedKeys, {
        kind: "barRange",
        startBar: audioInpaintTarget.barRange.startBar,
        endBar: audioInpaintTarget.barRange.endBar,
        startBeat,
        endBeat,
        sectionNames: sectionNamesForBarRange(project, audioInpaintTarget.barRange),
      }, 1, true);
    }
  }

  const audioReferenceConditioningTarget = options?.audioReferenceConditioningTarget;
  if (audioReferenceConditioningTarget) {
    const located = findClipOnProject(
      project,
      audioReferenceConditioningTarget.clipId,
    );
    if (located && located.track.kind === "audio") {
      const audioClip = located.clip as AudioClip;
      const clipEnd = audioClip.startBeat + audioClip.durationBeats;
      const { startBeat, endBeat } = barRangeToBeatRange(
        audioReferenceConditioningTarget.barRange.startBar,
        audioReferenceConditioningTarget.barRange.endBar,
        project.timeSignature,
      );
      addScoredRef(scored, seen, suppressedKeys, {
        kind: "audioClip",
        clipId: audioClip.id,
        trackId: located.track.id,
        trackName: located.track.name,
        name: audioClip.name,
        clipStartBeat: audioClip.startBeat,
        clipEndBeat: clipEnd,
        scopeStartBeat: startBeat,
        scopeEndBeat: endBeat,
        scopeBarRange: audioReferenceConditioningTarget.barRange,
        scopeHasOverlap: true,
        ...describeClipTakes(audioClip),
      }, 0, true);
      addScoredRef(scored, seen, suppressedKeys, {
        kind: "barRange",
        startBar: audioReferenceConditioningTarget.barRange.startBar,
        endBar: audioReferenceConditioningTarget.barRange.endBar,
        startBeat,
        endBeat,
        sectionNames: sectionNamesForBarRange(
          project,
          audioReferenceConditioningTarget.barRange,
        ),
      }, 1, true);
    }
  }

  const audioStemSeparationTarget = options?.audioStemSeparationTarget;
  if (audioStemSeparationTarget) {
    const located = findClipOnProject(
      project,
      audioStemSeparationTarget.clipId,
    );
    if (located && located.track.kind === "audio") {
      const audioClip = located.clip as AudioClip;
      const clipScope = effectiveClipScope(project, audioClip);
      const clipEnd = audioClip.startBeat + audioClip.durationBeats;
      addScoredRef(scored, seen, suppressedKeys, {
        kind: "audioClip",
        clipId: audioClip.id,
        trackId: located.track.id,
        trackName: located.track.name,
        name: audioClip.name,
        clipStartBeat: audioClip.startBeat,
        clipEndBeat: clipEnd,
        scopeStartBeat: clipScope.scopeStartBeat,
        scopeEndBeat: clipScope.scopeEndBeat,
        scopeHasOverlap: clipScope.scopeHasOverlap,
        ...(clipScope.scopeBarRange ? { scopeBarRange: clipScope.scopeBarRange } : {}),
        ...describeClipTakes(audioClip),
      }, 0, true);
      addScoredRef(scored, seen, suppressedKeys, {
        kind: "track",
        trackId: located.track.id,
        name: located.track.name,
        trackKind: located.track.kind,
      }, 1, true);
    }
  }

  const audioTarget = options?.audioTarget;
  if (audioTarget) {
    const track = project.tracks.find((t) => t.id === audioTarget.trackId);
    if (track) {
      const { startBeat, endBeat } = barRangeToBeatRange(
        audioTarget.barRange.startBar,
        audioTarget.barRange.endBar,
        project.timeSignature,
      );
      addScoredRef(scored, seen, suppressedKeys, {
        kind: "track",
        trackId: track.id,
        name: track.name,
        trackKind: track.kind,
        scopeBarRange: audioTarget.barRange,
      }, 0, true);
      addScoredRef(scored, seen, suppressedKeys, {
        kind: "barRange",
        startBar: audioTarget.barRange.startBar,
        endBar: audioTarget.barRange.endBar,
        startBeat,
        endBeat,
        sectionNames: sectionNamesForBarRange(project, audioTarget.barRange),
      }, 1, true);
    }
  }

  return finalizeContextRefs(scored);
}

function formatScopeRangeLabel(
  scopeBarRange: { startBar: number; endBar: number } | undefined,
  scopeHasOverlap: boolean | undefined,
): string {
  if (scopeHasOverlap === false) {
    return " · no overlap";
  }
  if (scopeBarRange != null) {
    return ` · ${formatBarsLabel(scopeBarRange)}`;
  }
  return "";
}

export function formatContextRefLabel(ref: AgentContextRef): string {
  switch (ref.kind) {
    case "barRange": {
      const sectionPart =
        ref.sectionNames && ref.sectionNames.length > 0
          ? ` · ${ref.sectionNames.join(", ")}`
          : "";
      return `${formatBarsLabel(ref)}${sectionPart}`;
    }
    case "track": {
      const range =
        ref.scopeBarRange != null
          ? ` · ${formatBarsLabel(ref.scopeBarRange)}`
          : "";
      const kindLabel = ref.trackKind === "midi" ? "MIDI" : "Audio";
      return `${ref.name} · ${kindLabel}${range}`;
    }
    case "section":
      return `${ref.name} · ${formatBarsLabel(ref)}`;
    case "audioClip":
      return `${ref.trackName} · ${ref.name}${formatScopeRangeLabel(ref.scopeBarRange, ref.scopeHasOverlap)}`;
    case "midiClip":
      return `${ref.trackName} · ${ref.name}${formatScopeRangeLabel(ref.scopeBarRange, ref.scopeHasOverlap)}`;
  }
}
