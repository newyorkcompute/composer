import {
  applyPatches,
  cloneProject,
  normalizeSectionName,
  normalizeTrackName,
  selectionAfterTrackRemoval,
} from "./helpers";
import { derivePostApplyMidiSelection } from "./apply-midi-selection";
import { preflightCommitOnlySectionPatches } from "./preview-apply";
import { mergePreviewTransaction } from "./preview-transaction";
import {
  addSectionToProject,
  barRangesEqual,
  clampSectionBounds,
  reorderProjectSections,
  sectionIndexInTimelineOrder,
  sectionRange,
  selectionAfterSectionRemoval,
  splitSectionAtBar,
  syncSelectionAfterSectionUpdate,
} from "@/lib/editor/section-edit";
import {
  reorderProjectTracks,
  trackIndexInOrder,
} from "@/lib/editor/track-reorder";
import { isInstrumentId } from "@/lib/audio/instruments";
import { TRACK_VOLUME_MAX_LINEAR } from "@/lib/audio/track-volume";
import { projectEndBeat } from "@/lib/editor/clip-edit";
import { DEMO_PROJECT } from "./demo";
import {
  resetTrackInsert,
  scrubInsertsSidechainForRemovedTracks,
  trackInsertsEqual,
  updateCompressorSidechainSource,
  updateTrackInsertBypass,
  updateTrackInsertParam,
} from "@composer/desktop/shared/track-inserts";
import {
  clampSendGain,
  createTrackSend,
  MAX_TRACK_SENDS,
  scrubTrackSendsForRemovedTracks,
  trackSendsEqual,
} from "@composer/desktop/shared/track-sends";
import {
  clearAutomationLane,
  deleteAutomationPoints,
  moveAutomationPoint,
  moveAutomationPoints,
  setAutomationEnabled,
  upsertAutomationPoint,
} from "@composer/desktop/shared/track-automation";
import { isV11AutomationTarget } from "@composer/desktop/shared/automation-targets";
import type {
  HistoryEntry,
  PreviewTake,
  Project,
  ProjectPatch,
  ProjectStore,
  SourceTrack,
  StoreAction,
  TrackId,
} from "./types";
import { isAuxTrack, trackHasSends } from "./types";
import { NOTE_NAMES, SCALE_NAMES } from "./types";

const MAX_HISTORY = 50;

export function createInitialStore(project: Project = DEMO_PROJECT): ProjectStore {
  return {
    committed: cloneProject(project),
    contentRevision: 0,
    past: [],
    future: [],
    preview: null,
  };
}

/** True when committed content differs from the last saved revision. */
export function isProjectCommittedContentDirty(
  store: ProjectStore,
  savedRevision: number,
): boolean {
  return store.contentRevision !== savedRevision;
}

export function isPreviewActive(store: ProjectStore): boolean {
  return store.preview !== null;
}

/** True when committed content differs from last save/load or a preview is active. */
export function isProjectContentDirty(
  store: ProjectStore,
  savedRevision: number,
): boolean {
  return (
    isProjectCommittedContentDirty(store, savedRevision) ||
    isPreviewActive(store)
  );
}

export function projectReducer(state: ProjectStore, action: StoreAction): ProjectStore {
  switch (action.type) {
    case "LOAD_PROJECT":
      return createInitialStore(action.project);

    case "SET_SELECTION":
      return {
        ...state,
        committed: {
          ...state.committed,
          selection: action.selection,
        },
      };

    case "SET_TRACK_MUTE":
      return withCommitted(state, (project) => ({
        ...project,
        tracks: project.tracks.map((track) =>
          track.id === action.trackId ? { ...track, mute: action.mute } : track,
        ),
      }));

    case "SET_TRACK_SOLO":
      return withCommitted(state, (project) => ({
        ...project,
        tracks: project.tracks.map((track) => {
          if (track.id === action.trackId) return { ...track, solo: action.solo };
          if (action.solo) return { ...track, solo: false };
          return track;
        }),
      }));

    case "SET_TRACK_VOLUME":
      return withCommitted(state, (project) => ({
        ...project,
        tracks: project.tracks.map((track) =>
          track.id === action.trackId
            ? {
                ...track,
                volume: clamp(action.volume, 0, TRACK_VOLUME_MAX_LINEAR),
              }
            : track,
        ),
      }));

    case "SET_TRACK_PAN":
      return withCommitted(state, (project) => ({
        ...project,
        tracks: project.tracks.map((track) =>
          track.id === action.trackId ? { ...track, pan: clamp(action.pan, -1, 1) } : track,
        ),
      }));

    case "SET_MASTER_VOLUME":
      return withCommitted(state, (project) => ({
        ...project,
        masterVolume: clamp(action.volume, 0, 1),
      }));

    case "SET_TRACK_INSTRUMENT": {
      if (!isInstrumentId(action.instrumentId)) return state;
      const track = state.committed.tracks.find((t) => t.id === action.trackId);
      if (!track || track.kind !== "midi" || track.instrumentId === action.instrumentId) {
        return state;
      }
      return withCommitted(state, (project) => ({
        ...project,
        tracks: project.tracks.map((t) =>
          t.id === action.trackId && t.kind === "midi"
            ? { ...t, instrumentId: action.instrumentId }
            : t,
        ),
      }));
    }

    case "START_PREVIEW":
      return {
        ...state,
        preview: {
          takes: action.transaction.takes,
          activeTakeId: action.transaction.activeTakeId,
        },
      };

    case "MERGE_PREVIEW":
      return {
        ...state,
        preview: mergePreviewTransaction(getActiveTake(state), action.transaction),
      };

    case "SET_ACTIVE_TAKE":
      if (!state.preview) return state;
      return {
        ...state,
        preview: { ...state.preview, activeTakeId: action.takeId },
      };

    case "APPLY_PREVIEW": {
      const take = getActiveTake(state);
      if (!take) return state;
      if (!preflightCommitOnlySectionPatches(state.committed, take.commitOnlyPatches)) {
        return state;
      }
      const appliedPatches = patchesForPreviewApply(take);
      const nextProject = applyPatches(state.committed, appliedPatches);
      const selection = derivePostApplyMidiSelection(
        state.committed.selection,
        take.patches,
        nextProject,
      );
      const next = { ...nextProject, selection };
      return {
        committed: next,
        contentRevision: state.contentRevision + 1,
        past: pushHistory(state.past, state.committed, state.contentRevision),
        future: [],
        preview: null,
      };
    }

    case "REJECT_PREVIEW":
      return { ...state, preview: null };

    case "COMMIT_PATCHES":
      return withCommitted(state, (project) => applyPatches(project, action.patches));

    case "ADD_MIDI_TRACK":
      return withCommitted(state, (project) => ({
        ...project,
        tracks: [...project.tracks, action.track],
      }));

    case "ADD_AUDIO_TRACK":
      return withCommitted(state, (project) => ({
        ...project,
        tracks: [...project.tracks, action.track],
      }));

    case "ADD_AUX_TRACK":
      return withCommitted(state, (project) => ({
        ...project,
        tracks: [...project.tracks, action.track],
      }));

    case "ADD_AUDIO_CLIP":
      return withCommitted(state, (project) =>
        applyPatches(project, [
          { type: "addAudioClip", trackId: action.trackId, clip: action.clip },
        ]),
      );

    case "RENAME_TRACK": {
      const normalized = normalizeTrackName(action.name);
      if (!normalized) return state;
      const track = state.committed.tracks.find((t) => t.id === action.trackId);
      if (!track || track.name === normalized) return state;
      return withCommitted(state, (project) => ({
        ...project,
        tracks: project.tracks.map((t) =>
          t.id === action.trackId ? { ...t, name: normalized } : t,
        ),
      }));
    }

    case "REMOVE_TRACKS": {
      const ids = new Set(action.trackIds);
      const removed = state.committed.tracks.filter((t) => ids.has(t.id));
      if (removed.length === 0) return state;
      const resolved = resolveProject(state);
      let selection = resolved.selection;
      const resolvedTracksById = new Map(
        resolved.tracks.map((track) => [track.id, track]),
      );
      for (const track of removed) {
        const resolvedRemoved = resolvedTracksById.get(track.id) ?? track;
        selection = selectionAfterTrackRemoval(
          { ...resolved, selection },
          resolvedRemoved,
        );
      }
      const scrubbedTracks = state.committed.tracks
        .filter((t) => !ids.has(t.id))
        .map((track) => {
          const nextInserts = scrubInsertsSidechainForRemovedTracks(track.inserts, ids);
          if (trackHasSends(track)) {
            const nextSends = scrubTrackSendsForRemovedTracks(track.sends, ids);
            if (
              !trackSendsEqual(nextSends, track.sends) ||
              nextInserts !== track.inserts
            ) {
              return { ...track, sends: nextSends, inserts: nextInserts };
            }
            return track;
          }
          if (nextInserts !== track.inserts) {
            return { ...track, inserts: nextInserts };
          }
          return track;
        });
      const next = {
        ...state.committed,
        tracks: scrubbedTracks,
        selection,
      };
      return {
        committed: next,
        contentRevision: state.contentRevision + 1,
        past: pushHistory(state.past, state.committed, state.contentRevision),
        future: [],
        preview: null,
      };
    }

    case "ADD_TRACK_SEND": {
      const track = state.committed.tracks.find((t) => t.id === action.trackId);
      if (!track || !trackHasSends(track) || track.locked) return state;
      if (action.destTrackId === action.trackId) return state;
      if (track.sends.length >= MAX_TRACK_SENDS) return state;
      const dest = state.committed.tracks.find((t) => t.id === action.destTrackId);
      if (!dest || !isAuxTrack(dest)) return state;
      const gain = action.gain !== undefined ? clampSendGain(action.gain) : null;
      if (action.gain !== undefined && gain === null) return state;
      const send = createTrackSend(action.destTrackId, {
        gain: gain ?? undefined,
        preFader: action.preFader,
      });
      return withCommitted(state, (project) =>
        mapSourceTrack(project, action.trackId, (source) => ({
          ...source,
          sends: [...source.sends, send],
        })),
      );
    }

    case "SET_TRACK_SEND_GAIN": {
      const gain = clampSendGain(action.gain);
      if (gain === null) return state;
      const track = state.committed.tracks.find((t) => t.id === action.trackId);
      if (!track || !trackHasSends(track) || track.locked) return state;
      const existing = track.sends.find((s) => s.id === action.sendId);
      if (!existing || existing.gain === gain) return state;
      return withCommitted(state, (project) =>
        mapSourceTrack(project, action.trackId, (source) => ({
          ...source,
          sends: source.sends.map((s) =>
            s.id === action.sendId ? { ...s, gain } : s,
          ),
        })),
      );
    }

    case "SET_TRACK_SEND_PRE_FADER": {
      const track = state.committed.tracks.find((t) => t.id === action.trackId);
      if (!track || !trackHasSends(track) || track.locked) return state;
      const existing = track.sends.find((s) => s.id === action.sendId);
      if (!existing || existing.preFader === action.preFader) return state;
      return withCommitted(state, (project) =>
        mapSourceTrack(project, action.trackId, (source) => ({
          ...source,
          sends: source.sends.map((s) =>
            s.id === action.sendId ? { ...s, preFader: action.preFader } : s,
          ),
        })),
      );
    }

    case "SET_TRACK_SEND_MUTE": {
      const track = state.committed.tracks.find((t) => t.id === action.trackId);
      if (!track || !trackHasSends(track) || track.locked) return state;
      const existing = track.sends.find((s) => s.id === action.sendId);
      if (!existing || existing.muted === action.muted) return state;
      return withCommitted(state, (project) =>
        mapSourceTrack(project, action.trackId, (source) => ({
          ...source,
          sends: source.sends.map((s) =>
            s.id === action.sendId ? { ...s, muted: action.muted } : s,
          ),
        })),
      );
    }

    case "SET_TRACK_SEND_DEST": {
      if (action.destTrackId === action.trackId) return state;
      const dest = state.committed.tracks.find((t) => t.id === action.destTrackId);
      if (!dest || !isAuxTrack(dest)) return state;
      const track = state.committed.tracks.find((t) => t.id === action.trackId);
      if (!track || !trackHasSends(track) || track.locked) return state;
      const existing = track.sends.find((s) => s.id === action.sendId);
      if (!existing || existing.destTrackId === action.destTrackId) return state;
      return withCommitted(state, (project) =>
        mapSourceTrack(project, action.trackId, (source) => ({
          ...source,
          sends: source.sends.map((s) =>
            s.id === action.sendId ? { ...s, destTrackId: action.destTrackId } : s,
          ),
        })),
      );
    }

    case "REMOVE_TRACK_SEND": {
      const track = state.committed.tracks.find((t) => t.id === action.trackId);
      if (!track || !trackHasSends(track) || track.locked) return state;
      if (!track.sends.some((s) => s.id === action.sendId)) return state;
      return withCommitted(state, (project) =>
        mapSourceTrack(project, action.trackId, (source) => ({
          ...source,
          sends: source.sends.filter((s) => s.id !== action.sendId),
        })),
      );
    }

    case "SET_TRACK_COMPRESSOR_SIDECHAIN": {
      const track = state.committed.tracks.find((t) => t.id === action.trackId);
      if (!track || track.locked) return state;
      const sourceId = action.sidechainSourceTrackId;
      if (sourceId !== null) {
        if (sourceId === action.trackId) return state;
        const source = state.committed.tracks.find((t) => t.id === sourceId);
        if (!source) return state;
      }
      const nextInserts = updateCompressorSidechainSource(
        track.inserts,
        action.sidechainSourceTrackId,
      );
      if (nextInserts === track.inserts) return state;
      return withCommitted(state, (project) => ({
        ...project,
        tracks: project.tracks.map((t) =>
          t.id === action.trackId ? { ...t, inserts: nextInserts } : t,
        ),
      }));
    }

    case "REORDER_TRACKS": {
      const fromIndex = trackIndexInOrder(state.committed.tracks, action.trackId);
      if (fromIndex < 0) return state;
      const next = reorderProjectTracks(state.committed, fromIndex, action.toIndex);
      if (!next) return state;
      return withCommitted(state, () => next);
    }

    case "ADD_SECTION": {
      const next = addSectionToProject(state.committed, action.section);
      if (!next) return state;
      return withCommitted(state, () => next);
    }

    case "SPLIT_SECTION": {
      const normalized = normalizeSectionName(action.newSection.name);
      if (!normalized) return state;
      const next = splitSectionAtBar(state.committed, action.sectionId, action.bar, {
        ...action.newSection,
        name: normalized,
      });
      if (!next) return state;
      return withCommitted(state, () => next);
    }

    case "UPDATE_SECTION": {
      const oldSection = state.committed.sections.find(
        (section) => section.id === action.sectionId,
      );
      if (!oldSection) return state;

      const normalizedName =
        action.name === undefined ? oldSection.name : normalizeSectionName(action.name);
      if (!normalizedName) return state;

      const bounds = clampSectionBounds(state.committed, action.sectionId, {
        startBar: action.startBar ?? oldSection.startBar,
        endBar: action.endBar ?? oldSection.endBar,
      });
      if (!bounds) return state;

      const nextColor =
        action.color === undefined
          ? oldSection.color
          : action.color === null
            ? undefined
            : action.color;

      const nextSection = {
        ...oldSection,
        name: normalizedName,
        color: nextColor,
        startBar: bounds.startBar,
        endBar: bounds.endBar,
      };

      if (
        oldSection.name === nextSection.name &&
        oldSection.color === nextSection.color &&
        barRangesEqual(sectionRange(oldSection), sectionRange(nextSection))
      ) {
        return state;
      }

      return withCommitted(state, (project) => ({
        ...project,
        sections: project.sections.map((section) =>
          section.id === action.sectionId ? nextSection : section,
        ),
        selection: syncSelectionAfterSectionUpdate(project, oldSection, nextSection),
      }));
    }

    case "REMOVE_SECTION": {
      const removed = state.committed.sections.find(
        (section) => section.id === action.sectionId,
      );
      if (!removed) return state;
      return withCommitted(state, (project) => ({
        ...project,
        sections: project.sections.filter((section) => section.id !== action.sectionId),
        selection: selectionAfterSectionRemoval(project, removed),
      }));
    }

    case "REORDER_SECTIONS": {
      const fromIndex = sectionIndexInTimelineOrder(
        state.committed.sections,
        action.sectionId,
      );
      if (fromIndex < 0) return state;
      const next = reorderProjectSections(
        state.committed,
        fromIndex,
        action.toIndex,
      );
      if (!next) return state;
      return withCommitted(state, () => next);
    }

    case "SET_TEMPO": {
      if (!Number.isFinite(action.tempo)) return state;
      const tempo = clamp(action.tempo, 20, 300);
      if (state.committed.tempo === tempo) return state;
      return withCommitted(state, (project) => ({ ...project, tempo }));
    }

    case "SET_KEY": {
      if (!(NOTE_NAMES as readonly string[]).includes(action.key)) return state;
      if (state.committed.key === action.key) return state;
      return withCommitted(state, (project) => ({ ...project, key: action.key }));
    }

    case "SET_SCALE": {
      if (!(SCALE_NAMES as readonly string[]).includes(action.scale)) return state;
      if (state.committed.scale === action.scale) return state;
      return withCommitted(state, (project) => ({ ...project, scale: action.scale }));
    }

    case "SET_LENGTH_BARS": {
      if (!Number.isFinite(action.lengthBars)) return state;
      const lengthBars = clamp(Math.round(action.lengthBars), 1, 10_000);
      if (state.committed.lengthBars === lengthBars) return state;
      return withCommitted(state, (project) => ({ ...project, lengthBars }));
    }

    case "SET_TRACK_INSERT_BYPASS": {
      const track = state.committed.tracks.find((t) => t.id === action.trackId);
      if (!track || track.locked) return state;
      const nextInserts = updateTrackInsertBypass(track.inserts, action.slot, action.bypass);
      if (nextInserts === track.inserts) return state;
      return withCommitted(state, (project) => ({
        ...project,
        tracks: project.tracks.map((t) =>
          t.id === action.trackId ? { ...t, inserts: nextInserts } : t,
        ),
      }));
    }

    case "SET_TRACK_INSERT_PARAM": {
      const track = state.committed.tracks.find((t) => t.id === action.trackId);
      if (!track || track.locked) return state;
      const nextInserts = updateTrackInsertParam(
        track.inserts,
        action.slot,
        action.param,
        action.value,
      );
      if (nextInserts === null || nextInserts === track.inserts) return state;
      return withCommitted(state, (project) => ({
        ...project,
        tracks: project.tracks.map((t) =>
          t.id === action.trackId ? { ...t, inserts: nextInserts } : t,
        ),
      }));
    }

    case "RESET_TRACK_INSERT": {
      const track = state.committed.tracks.find((t) => t.id === action.trackId);
      if (!track || track.locked) return state;
      const nextInserts = resetTrackInsert(track.inserts, action.slot, {
        preserveBypass: action.preserveBypass,
      });
      if (trackInsertsEqual(nextInserts, track.inserts)) return state;
      return withCommitted(state, (project) => ({
        ...project,
        tracks: project.tracks.map((t) =>
          t.id === action.trackId ? { ...t, inserts: nextInserts } : t,
        ),
      }));
    }

    case "UPSERT_TRACK_AUTOMATION_POINT": {
      if (!isV11AutomationTarget(action.target)) return state;
      const track = state.committed.tracks.find((t) => t.id === action.trackId);
      if (!track || track.locked) return state;
      const endBeat = projectEndBeat(
        state.committed.lengthBars,
        state.committed.timeSignature.beatsPerBar,
      );
      const result = upsertAutomationPoint({
        automation: track.automation,
        target: action.target,
        point: action.point,
        projectEndBeat: endBeat,
      });
      if (!result.changed) return state;
      return withCommitted(state, (project) => ({
        ...project,
        tracks: project.tracks.map((t) =>
          t.id === action.trackId ? { ...t, automation: result.automation } : t,
        ),
      }));
    }

    case "MOVE_TRACK_AUTOMATION_POINT": {
      if (!isV11AutomationTarget(action.target)) return state;
      const track = state.committed.tracks.find((t) => t.id === action.trackId);
      if (!track || track.locked) return state;
      const endBeat = projectEndBeat(
        state.committed.lengthBars,
        state.committed.timeSignature.beatsPerBar,
      );
      const result = moveAutomationPoint({
        automation: track.automation,
        target: action.target,
        pointId: action.pointId,
        beat: action.beat,
        value: action.value,
        projectEndBeat: endBeat,
      });
      if (!result.changed) return state;
      return withCommitted(state, (project) => ({
        ...project,
        tracks: project.tracks.map((t) =>
          t.id === action.trackId ? { ...t, automation: result.automation } : t,
        ),
      }));
    }

    case "MOVE_TRACK_AUTOMATION_POINTS": {
      if (!isV11AutomationTarget(action.target)) return state;
      const track = state.committed.tracks.find((t) => t.id === action.trackId);
      if (!track || track.locked) return state;
      const endBeat = projectEndBeat(
        state.committed.lengthBars,
        state.committed.timeSignature.beatsPerBar,
      );
      const result = moveAutomationPoints({
        automation: track.automation,
        target: action.target,
        moves: action.moves,
        projectEndBeat: endBeat,
      });
      if (!result.changed) return state;
      return withCommitted(state, (project) => ({
        ...project,
        tracks: project.tracks.map((t) =>
          t.id === action.trackId ? { ...t, automation: result.automation } : t,
        ),
      }));
    }

    case "DELETE_TRACK_AUTOMATION_POINTS": {
      if (!isV11AutomationTarget(action.target)) return state;
      const track = state.committed.tracks.find((t) => t.id === action.trackId);
      if (!track || track.locked) return state;
      const result = deleteAutomationPoints({
        automation: track.automation,
        target: action.target,
        pointIds: action.pointIds,
      });
      if (!result.changed) return state;
      return withCommitted(state, (project) => ({
        ...project,
        tracks: project.tracks.map((t) =>
          t.id === action.trackId ? { ...t, automation: result.automation } : t,
        ),
      }));
    }

    case "SET_TRACK_AUTOMATION_ENABLED": {
      if (!isV11AutomationTarget(action.target)) return state;
      const track = state.committed.tracks.find((t) => t.id === action.trackId);
      if (!track || track.locked) return state;
      const result = setAutomationEnabled({
        automation: track.automation,
        target: action.target,
        enabled: action.enabled,
      });
      if (!result.changed) return state;
      return withCommitted(state, (project) => ({
        ...project,
        tracks: project.tracks.map((t) =>
          t.id === action.trackId ? { ...t, automation: result.automation } : t,
        ),
      }));
    }

    case "CLEAR_TRACK_AUTOMATION_LANE": {
      if (!isV11AutomationTarget(action.target)) return state;
      const track = state.committed.tracks.find((t) => t.id === action.trackId);
      if (!track || track.locked) return state;
      const result = clearAutomationLane({
        automation: track.automation,
        target: action.target,
      });
      if (!result.changed) return state;
      return withCommitted(state, (project) => ({
        ...project,
        tracks: project.tracks.map((t) =>
          t.id === action.trackId ? { ...t, automation: result.automation } : t,
        ),
      }));
    }

    case "UNDO": {
      if (state.past.length === 0) return state;
      const entry = state.past[state.past.length - 1];
      return {
        committed: entry.project,
        contentRevision: entry.contentRevision,
        past: state.past.slice(0, -1),
        future: [
          { project: state.committed, contentRevision: state.contentRevision },
          ...state.future,
        ],
        preview: null,
      };
    }

    case "REDO": {
      if (state.future.length === 0) return state;
      const entry = state.future[0];
      return {
        committed: entry.project,
        contentRevision: entry.contentRevision,
        past: pushHistory(state.past, state.committed, state.contentRevision),
        future: state.future.slice(1),
        preview: null,
      };
    }

    default: {
      const _exhaustive: never = action;
      return _exhaustive;
    }
  }
}

export function resolveProject(state: ProjectStore): Project {
  const take = getActiveTake(state);
  if (!take) return state.committed;
  return applyPatches(state.committed, take.patches);
}

export function getActiveTake(state: ProjectStore): PreviewTake | null {
  if (!state.preview) return null;
  return (
    state.preview.takes.find((t) => t.id === state.preview!.activeTakeId) ?? null
  );
}

/** Visible preview patches plus commit-only patches applied together on Apply. */
export function patchesForPreviewApply(take: PreviewTake): readonly ProjectPatch[] {
  return [...take.patches, ...(take.commitOnlyPatches ?? [])];
}

function withCommitted(
  state: ProjectStore,
  fn: (project: Project) => Project,
): ProjectStore {
  const next = fn(state.committed);
  if (next === state.committed) return state;
  return {
    committed: next,
    contentRevision: state.contentRevision + 1,
    past: pushHistory(state.past, state.committed, state.contentRevision),
    future: [],
    preview: state.preview,
  };
}

function pushHistory(
  past: readonly HistoryEntry[],
  project: Project,
  contentRevision: number,
): HistoryEntry[] {
  const next = [...past, { project: cloneProject(project), contentRevision }];
  return next.length > MAX_HISTORY ? next.slice(next.length - MAX_HISTORY) : next;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function mapSourceTrack(
  project: Project,
  trackId: TrackId,
  fn: (track: SourceTrack) => SourceTrack,
): Project {
  return {
    ...project,
    tracks: project.tracks.map((track) => {
      if (track.id !== trackId || !trackHasSends(track)) return track;
      return fn(track);
    }),
  };
}

