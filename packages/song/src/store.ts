import {
  barBeats,
  parseTimeSignature,
  timeSignatureLabel,
} from "./time-signature";
import { withTimeSignature } from "./change-time-signature";
import {
  applyPatches,
  cloneProject,
  insertTrackAfter,
  normalizeSectionName,
  normalizeTrackName,
  selectionAfterTrackRemoval,
} from "./helpers";
import {
  removeTakesFromProject,
  selectTakeInProject,
} from "./clip-takes";
import { derivePostApplyMidiSelection } from "./apply-midi-selection";
import { preflightCommitOnlySectionPatches } from "./preview-apply";
import { mergePreviewTransaction } from "./preview-transaction";
import { withNewTrackColor, withSavedTrackColors } from "./track-colors";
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
} from "./section-edit";
import { reorderProjectTracks, trackIndexInOrder } from "./track-order";
import { isInstrumentId } from "./instruments";
import { TRACK_VOLUME_MAX_LINEAR } from "./track-volume";
import { projectEndBeat } from "./clip-edit";
import { DEMO_PROJECT } from "./demo";
import { findDeviceChannel, withChannelMix, withoutHiddenChannel } from "./device-channel";
import {
  saveTrackGroup,
  ungroupTracks,
  updateTrackGroup,
  withSolo,
  withTidyGroups,
} from "./track-groups";
import { removeSharedEffect, updateSharedEffect, withSend } from "./shared-effects";
import { trackInsertsSignature } from "./track-inserts";
import {
  clearAutomationLane,
  deleteAutomationPoints,
  moveAutomationPoint,
  moveAutomationPoints,
  setAutomationEnabled,
  upsertAutomationPoint,
} from "./track-automation";
import { isAutomationTarget } from "./automation-targets";
import type {
  HistoryEntry,
  MidiTrack,
  PreviewTake,
  Project,
  ProjectPatch,
  ProjectStore,
  StoreAction,
} from "./types";
import { MAX_PROJECT_BARS, MAX_TEMPO, MIN_TEMPO, NOTE_NAMES, SCALE_NAMES } from "./types";

const MAX_HISTORY = 50;

export function createInitialStore(project: Project = DEMO_PROJECT): ProjectStore {
  return {
    committed: withTidyGroups(withSavedTrackColors(cloneProject(project))),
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

    case "RENAME_PROJECT": {
      if (state.committed.name === action.name) return state;
      // The name follows the saved folder, so it isn't an edit and undo keeps it.
      const renamed = (entry: HistoryEntry): HistoryEntry => ({
        ...entry,
        project: { ...entry.project, name: action.name },
      });
      return {
        ...state,
        committed: { ...state.committed, name: action.name },
        past: state.past.map(renamed),
        future: state.future.map(renamed),
      };
    }

    case "SET_SELECTION":
      return {
        ...state,
        committed: {
          ...state.committed,
          selection: withoutHiddenChannel(action.selection),
        },
      };

    case "SET_TRACK_MUTE":
      return withCommitted(state, (project) => ({
        ...project,
        tracks: project.tracks.map((track) =>
          track.id === action.trackId ? { ...track, mute: action.mute } : track,
        ),
      }));

    case "SET_CHANNEL_SOLO":
      return withCommitted(state, (project) => withSolo(project, action.channelId, action.solo));

    case "SAVE_TRACK_GROUP": {
      const name = normalizeTrackName(action.group.name);
      if (!name || action.trackIds.length === 0) return state;
      return withCommitted(state, (project) =>
        saveTrackGroup(project, { id: action.group.id, name }, action.trackIds),
      );
    }

    case "UPDATE_TRACK_GROUP": {
      const { groupId, changes } = action;
      const name = changes.name === undefined ? undefined : normalizeTrackName(changes.name);
      if (name === null) return state;
      return withCommitted(state, (project) =>
        updateTrackGroup(project, groupId, { ...changes, ...(name && { name }) }),
      );
    }

    // Folding changes the view, not the song. It holds for the whole history, or undo would unfold.
    case "SET_GROUP_COLLAPSED": {
      const fold = (project: Project) =>
        updateTrackGroup(project, action.groupId, { collapsed: action.collapsed });
      const foldEntry = (entry: HistoryEntry) => ({ ...entry, project: fold(entry.project) });
      return {
        ...state,
        committed: fold(state.committed),
        past: state.past.map(foldEntry),
        future: state.future.map(foldEntry),
      };
    }

    case "UNGROUP_TRACKS":
      return withCommitted(state, (project) => ungroupTracks(project, action.groupId));

    case "ADD_SHARED_EFFECT":
      return withCommitted(state, (project) => ({
        ...project,
        sharedEffects: [...project.sharedEffects, action.effect],
      }));

    case "UPDATE_SHARED_EFFECT":
      return withCommitted(state, (project) =>
        updateSharedEffect(project, action.effectId, action.changes),
      );

    case "REMOVE_SHARED_EFFECT":
      return withCommitted(state, (project) => removeSharedEffect(project, action.effectId));

    case "SET_SEND":
      return withCommitted(state, (project) =>
        withSend(project, action.channelId, action.effectId, action.amount),
      );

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
      return withMidiTrack(state, action.trackId, ({ plugin, ...track }) =>
        plugin || track.instrumentId !== action.instrumentId
          ? { ...track, instrumentId: action.instrumentId }
          : null,
      );
    }
    case "SET_TRACK_PLUGIN":
      return withMidiTrack(state, action.trackId, (track) => ({ ...track, plugin: action.plugin }));

    case "START_PREVIEW":
      return {
        ...state,
        preview: action.transaction,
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
        take.selection ?? state.committed.selection,
        take.patches,
        nextProject,
      );
      const next = withTidyGroups({ ...nextProject, selection });
      return {
        committed: next,
        contentRevision: nextRevision(state),
        past: pushHistory(state.past, state.committed, state.contentRevision),
        future: [],
        preview: null,
      };
    }

    case "REJECT_PREVIEW":
      return { ...state, preview: null };

    case "COMMIT_PATCHES": {
      const next = withCommitted(state, (project) => applyPatches(project, action.patches));
      return action.joinsLastEdit ? { ...next, past: state.past } : next;
    }

    case "SELECT_CLIP_TAKE": {
      const next = selectTakeInProject(state.committed, action.clipId, action.takeNumber);
      if (next === state.committed) return state;
      // Comparing takes is listening, not editing, so it does not fill up undo.
      // It holds for the whole history, or undoing an edit would switch back.
      let revision = nextRevision(state);
      const switched = (entry: HistoryEntry): HistoryEntry => {
        const project = selectTakeInProject(entry.project, action.clipId, action.takeNumber);
        return project === entry.project
          ? entry
          : { project, contentRevision: revision++ };
      };
      return {
        ...state,
        committed: next,
        past: state.past.map(switched),
        future: state.future.map(switched),
        contentRevision: revision,
      };
    }

    case "REMOVE_CLIP_TAKES":
      return withCommitted(state, (project) =>
        removeTakesFromProject(project, action.clipId, action.takeNumbers),
      );

    case "ADD_MIDI_TRACK":
      return withCommitted(state, (project) => ({
        ...project,
        tracks: insertTrackAfter(
          project.tracks,
          withNewTrackColor(project.tracks, action.track),
          action.afterTrackId,
        ),
      }));

    case "ADD_AUDIO_TRACK":
      return withCommitted(state, (project) => ({
        ...project,
        tracks: insertTrackAfter(
          project.tracks,
          withNewTrackColor(project.tracks, action.track),
          action.afterTrackId,
        ),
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
      const next = withTidyGroups({
        ...state.committed,
        tracks: state.committed.tracks.filter((t) => !ids.has(t.id)),
        selection,
      });
      return {
        committed: next,
        contentRevision: nextRevision(state),
        past: pushHistory(state.past, state.committed, state.contentRevision),
        future: [],
        preview: null,
      };
    }

    case "REORDER_TRACKS": {
      const fromIndex = trackIndexInOrder(state.committed.tracks, action.trackId);
      if (fromIndex < 0) return state;
      const next = reorderProjectTracks(state.committed, fromIndex, action.toIndex, action.groupId);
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
      const tempo = clamp(action.tempo, MIN_TEMPO, MAX_TEMPO);
      if (state.committed.tempo === tempo) return state;
      return withCommitted(state, (project) => ({ ...project, tempo }));
    }

    case "SET_TIME_SIGNATURE": {
      const label = timeSignatureLabel(action.timeSignature);
      const timeSignature = parseTimeSignature(label);
      if (!timeSignature || timeSignatureLabel(state.committed.timeSignature) === label) {
        return state;
      }
      return withCommitted(state, (project) => withTimeSignature(project, timeSignature));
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
      const lengthBars = clamp(Math.round(action.lengthBars), 1, MAX_PROJECT_BARS);
      if (state.committed.lengthBars === lengthBars) return state;
      return withCommitted(state, (project) => ({ ...project, lengthBars }));
    }

    case "SET_CHANNEL_INSERTS": {
      const { channelId, inserts } = action;
      const channel = findDeviceChannel(state.committed, channelId);
      if (!channel || channel.locked) return state;
      if (trackInsertsSignature(inserts) === trackInsertsSignature(channel.inserts)) return state;
      return withCommitted(state, (project) => withChannelMix(project, channelId, { inserts }));
    }

    case "UPSERT_TRACK_AUTOMATION_POINT": {
      if (!isAutomationTarget(action.target)) return state;
      const track = state.committed.tracks.find((t) => t.id === action.trackId);
      if (!track || track.locked) return state;
      const endBeat = projectEndBeat(
        state.committed.lengthBars,
        barBeats(state.committed.timeSignature),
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
      if (!isAutomationTarget(action.target)) return state;
      const track = state.committed.tracks.find((t) => t.id === action.trackId);
      if (!track || track.locked) return state;
      const endBeat = projectEndBeat(
        state.committed.lengthBars,
        barBeats(state.committed.timeSignature),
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
      if (!isAutomationTarget(action.target)) return state;
      const track = state.committed.tracks.find((t) => t.id === action.trackId);
      if (!track || track.locked) return state;
      const endBeat = projectEndBeat(
        state.committed.lengthBars,
        barBeats(state.committed.timeSignature),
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
      if (!isAutomationTarget(action.target)) return state;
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
      if (!isAutomationTarget(action.target)) return state;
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
      if (!isAutomationTarget(action.target)) return state;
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

    case "RESTORE_PROJECT":
      return withCommitted(state, ({ id, name, removedTakeAssets = [] }) => ({
        ...action.project,
        // These follow the saved folder and its files, not the state of the song.
        id,
        name,
        removedTakeAssets: [
          ...new Set([...(action.project.removedTakeAssets ?? []), ...removedTakeAssets]),
        ],
      }));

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

/** `change` returns null to leave the track as it is. */
function withMidiTrack(
  state: ProjectStore,
  trackId: string,
  change: (track: MidiTrack) => MidiTrack | null,
): ProjectStore {
  const track = state.committed.tracks.find(({ id }) => id === trackId);
  const changed = track?.kind === "midi" ? change(track) : null;
  if (!changed) return state;
  return withCommitted(state, (project) => ({
    ...project,
    tracks: project.tracks.map((other) => (other === track ? changed : other)),
  }));
}

function withCommitted(
  state: ProjectStore,
  fn: (project: Project) => Project,
): ProjectStore {
  const next = withTidyGroups(fn(state.committed));
  if (next === state.committed) return state;
  return {
    committed: next,
    contentRevision: nextRevision(state),
    past: pushHistory(state.past, state.committed, state.contentRevision),
    future: [],
    preview: state.preview,
  };
}

/** Unused so far, also by undone edits, so a saved revision never means two things. */
function nextRevision({ contentRevision, past, future }: ProjectStore): number {
  return (
    Math.max(
      contentRevision,
      ...[...past, ...future].map((entry) => entry.contentRevision),
    ) + 1
  );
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

