import {
  barBeats,
  parseTimeSignature,
  timeSignatureLabel,
} from "./time-signature";
import { moveToKey } from "./change-key";
import { withTempo } from "./change-tempo";
import { withTimeSignature } from "./change-time-signature";
import {
  applyPatches,
  cloneProject,
  findMidiTrack,
  findTrack,
  getActiveTake,
  insertTrackAfter,
  normalizeSectionName,
  normalizeTrackName,
  resolveProject,
  selectionAfterTrackRemoval,
} from "./helpers";
import {
  removeTakesFromProject,
  hasTakeParts,
  selectTakeInProject,
} from "./clip-takes";
import { existingSelection } from "./existing-selection";
import { selectionAfterReplacingClips } from "./apply-midi-selection";
import {
  isStagedTrack,
  mergePreviewTransaction,
  withoutStagedMutes,
  withStagedTracks,
} from "./preview-transaction";
import { withBouncedTrack } from "./bounced-track";
import { withNewTrackColor, withSavedTrackColors } from "./track-colors";
import {
  addSectionToProject,
  barRangesEqual,
  clampSectionBounds,
  sectionRange,
  selectionAfterSectionRemoval,
  splitSectionAtBar,
  syncSelectionAfterSectionUpdate,
} from "./section-edit";
import { isSameData } from "./same-data";
import { reorderProjectTracks } from "./track-order";
import { isDrumKitId, isInstrumentId } from "./instruments";
import { TRACK_VOLUME_MAX_LINEAR } from "./track-volume";
import { projectEndBeat } from "./clip-edit";
import { DEMO_PROJECT } from "./demo";
import {
  findAutomationChannel,
  findDeviceChannel,
  withChannelMix,
  withFaderMoved,
  withoutHiddenChannel,
  withoutOrphanedCurves,
} from "./device-channel";
import { MASTER_CHANNEL_ID } from "./mix-channels";
import {
  saveTrackGroup,
  ungroupTracks,
  updateTrackGroup,
  withSolo,
  withTidyGroups,
} from "./track-groups";
import { removeSharedEffect, updateSharedEffect, withSend } from "./shared-effects";
import {
  trackInsertsSignature,
  withInsertKnob,
  withKnob,
  withKnobValues,
  withoutInsertKnob,
  withoutKnob,
  withPluginState,
} from "./track-inserts";
import {
  clearAutomationLane,
  deleteAutomationPoints,
  moveAutomationPoints,
  setAutomationEnabled,
  upsertAutomationPoint,
  type AutomationMutationResult,
} from "./track-automation";
import { hasAutomationTarget } from "./automation-targets";
import type {
  Beat,
  HistoryEntry,
  MidiTrack,
  PreviewTake,
  Project,
  ProjectPatch,
  ProjectStore,
  StoreAction,
  Track,
  TrackAutomation,
  TrackAutomationTarget,
  TrackId,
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

    // The tracks to mute or solo can be staged, committed or some of each. Each edit skips those it
    // doesn't have.
    case "SET_TRACK_MUTE": {
      const { trackIds, mute } = action;
      const edit = (project: Project): Project => ({
        ...project,
        tracks: project.tracks.map((track) =>
          trackIds.includes(track.id) ? { ...track, mute } : track,
        ),
      });
      return withCommitted(withStagedTracks(withoutStagedMutes(state, trackIds), edit), edit);
    }

    case "SET_CHANNEL_SOLO": {
      const edit = (project: Project) => withSolo(project, action.channelIds, action.solo);
      return withCommitted(withStagedTracks(state, edit), edit);
    }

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
      return withChannel(state, action.channelId, (project) =>
        withSend(project, action.channelId, action.effectId, action.amount),
      );

    case "SET_TRACK_VOLUME":
      return withTrack(state, action.trackId, {
        volume: clamp(action.volume, 0, TRACK_VOLUME_MAX_LINEAR),
      });

    case "SET_TRACK_PAN":
      return withTrack(state, action.trackId, { pan: clamp(action.pan, -1, 1) });

    case "SET_MASTER_VOLUME":
      return withCommitted(state, (project) => withFaderMoved(project, MASTER_CHANNEL_ID, { volume: action.volume }));

    case "SET_TRACK_INSTRUMENT": {
      if (!isInstrumentId(action.instrumentId)) return state;
      return withMidiTrack(state, action.trackId, ({ plugin, samples, ...track }) => {
        const isNew = track.instrumentId !== action.instrumentId;
        if (!plugin && !samples && !isNew) return null;
        // The user's own sounds stay on their pads when only the drums around them change.
        const keepsPads = isNew && isDrumKitId(track.instrumentId) && isDrumKitId(action.instrumentId);
        return {
          ...track,
          instrumentId: action.instrumentId,
          ...(keepsPads && samples && { samples }),
        };
      });
    }
    case "SET_TRACK_PLUGIN":
      return withMidiTrack(state, action.trackId, ({ samples: _, ...track }) => ({
        ...track,
        plugin:
          track.plugin?.name === action.plugin.name
            ? withKnobValues({ knobs: track.plugin.knobs, ...action.plugin }, action.values)
            : action.plugin,
      }));

    case "ADD_PLUGIN_KNOB":
    case "REMOVE_PLUGIN_KNOB": {
      const { channelId, insertId } = action;
      const channel = findAutomationChannel(resolveProject(state), channelId);
      if (!channel || channel.locked) return state;
      if (insertId !== undefined) {
        const inserts =
          action.type === "ADD_PLUGIN_KNOB"
            ? withInsertKnob(channel.inserts, insertId, action.knob)
            : withoutInsertKnob(channel.inserts, insertId, action.knobId);
        return projectReducer(state, { type: "SET_CHANNEL_INSERTS", channelId, inserts });
      }
      return withMidiTrack(state, channelId, (track) => {
        if (!track.plugin) return null;
        const plugin =
          action.type === "ADD_PLUGIN_KNOB"
            ? withKnob(track.plugin, action.knob)
            : withoutKnob(track.plugin, action.knobId);
        return plugin === track.plugin ? null : { ...track, plugin };
      });
    }

    case "SET_TRACK_SAMPLES":
      return withMidiTrack(state, action.trackId, ({ plugin: _, samples: __, ...track }) => ({
        ...track,
        instrumentId: action.instrumentId ?? track.instrumentId,
        ...(action.samples.length > 0 && { samples: action.samples }),
      }));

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

    case "APPLY_PREVIEW": {
      const take = getActiveTake(state);
      if (!take) return state;
      const appliedPatches = patchesForPreviewApply(take);
      const nextProject = applyPatches(state.committed, appliedPatches);
      const selection = selectionAfterReplacingClips(
        state.committed.selection,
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
      const next = withCommitted(state, (project) => {
        const edited = applyPatches(project, action.patches);
        return { ...edited, selection: existingSelection(edited) };
      });
      return action.joinsLastEdit ? { ...next, past: state.past } : next;
    }

    case "SELECT_CLIP_TAKE": {
      const next = selectTakeInProject(state.committed, action.clipId, action.takeNumber);
      if (next === state.committed) return state;
      // This replaces choices that took some work.
      if (hasTakeParts(state.committed, action.clipId)) return withCommitted(state, () => next);
      // Comparing takes is listening, not editing, so it does not fill up undo.
      // It holds for the whole history, or undoing an edit would switch back.
      let revision = nextRevision(state);
      const switched = (entry: HistoryEntry): HistoryEntry => {
        if (hasTakeParts(entry.project, action.clipId)) return entry;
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
    case "ADD_AUDIO_TRACK":
      return withCommitted(state, (project) => ({
        ...project,
        tracks: insertTrackAfter(
          project.tracks,
          withNewTrackColor(project.tracks, action.track),
          action.afterTrackId,
        ),
      }));

    case "ADD_BOUNCED_TRACK":
      return withCommitted(state, (project) =>
        withBouncedTrack(project, action.sourceTrackId, action.clip),
      );

    case "RENAME_TRACK": {
      const normalized = normalizeTrackName(action.name);
      if (!normalized) return state;
      const track = findTrack(resolveProject(state), action.trackId);
      if (!track || track.name === normalized) return state;
      return withTrack(state, action.trackId, { name: normalized });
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
        preview: state.preview,
      };
    }

    case "REORDER_TRACKS": {
      const fromIndex = state.committed.tracks.findIndex(({ id }) => id === action.trackId);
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

    case "SET_TEMPO": {
      if (!Number.isFinite(action.tempo)) return state;
      const tempo = clamp(action.tempo, MIN_TEMPO, MAX_TEMPO);
      if (state.committed.tempo === tempo) return state;
      return withCommitted(state, (project) => withTempo(project, tempo));
    }

    case "SET_TIME_SIGNATURE": {
      const label = timeSignatureLabel(action.timeSignature);
      const timeSignature = parseTimeSignature(label);
      if (!timeSignature || timeSignatureLabel(state.committed.timeSignature) === label) {
        return state;
      }
      return withCommitted(state, (project) => withTimeSignature(project, timeSignature));
    }

    case "MOVE_TO_KEY":
      if (state.committed.key === action.key && state.committed.scale === action.scale) {
        return state;
      }
      return withCommitted(state, (project) => moveToKey(project, action).project);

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

    case "SET_CHANNEL_INSERTS":
    case "SET_INSERT_PLUGIN_STATE": {
      const { channelId } = action;
      const channel = findDeviceChannel(resolveProject(state), channelId);
      if (!channel || channel.locked) return state;
      const inserts =
        action.type === "SET_CHANNEL_INSERTS"
          ? action.inserts
          : withPluginState(channel.inserts, action.insertId, action.state, action.values);
      if (trackInsertsSignature(inserts) === trackInsertsSignature(channel.inserts)) return state;
      return withChannel(state, channelId, (project) =>
        withChannelMix(project, channelId, { inserts }),
      );
    }

    case "UPSERT_TRACK_AUTOMATION_POINT":
      return withAutomation(state, action, (lane) =>
        upsertAutomationPoint({ ...lane, point: action.point }),
      );

    case "MOVE_TRACK_AUTOMATION_POINTS":
      return withAutomation(state, action, (lane) =>
        moveAutomationPoints({ ...lane, moves: action.moves }),
      );

    case "DELETE_TRACK_AUTOMATION_POINTS":
      return withAutomation(state, action, (lane) =>
        deleteAutomationPoints({ ...lane, pointIds: action.pointIds }),
      );

    case "SET_TRACK_AUTOMATION_ENABLED":
      return withAutomation(state, action, (lane) =>
        setAutomationEnabled({ ...lane, enabled: action.enabled }),
      );

    case "CLEAR_TRACK_AUTOMATION_LANE":
      return withAutomation(state, action, clearAutomationLane);

    // What the chat has staged stays: it only becomes part of the history when its turn ends.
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
        preview: state.preview,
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
        preview: state.preview,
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

/** Visible preview patches plus commit-only patches applied together on Apply. */
export function patchesForPreviewApply(take: PreviewTake): readonly ProjectPatch[] {
  return [...take.patches, ...(take.commitOnlyPatches ?? [])];
}

function withTrack(
  state: ProjectStore,
  trackId: TrackId,
  changes: Partial<Pick<Track, "volume" | "pan" | "name">>,
): ProjectStore {
  return withChannel(state, trackId, (project) => ({
    ...project,
    tracks: project.tracks.map((track) =>
      track.id === trackId ? { ...track, ...changes } : track,
    ),
  }));
}

/** Changes one automation lane, unless its channel is locked or the edit does nothing. */
function withAutomation(
  state: ProjectStore,
  { channelId, target }: { channelId: string; target: TrackAutomationTarget },
  edit: (lane: {
    automation: TrackAutomation;
    target: TrackAutomationTarget;
    projectEndBeat: Beat;
  }) => AutomationMutationResult,
): ProjectStore {
  const project = resolveProject(state);
  const { lengthBars, timeSignature } = project;
  const channel = findAutomationChannel(project, channelId);
  if (!channel || channel.locked || !hasAutomationTarget(channel, target)) return state;
  const { automation, changed } = edit({
    automation: channel.automation,
    target,
    projectEndBeat: projectEndBeat(lengthBars, barBeats(timeSignature)),
  });
  if (!changed) return state;
  return withChannel(state, channelId, (current) =>
    withChannelMix(current, channelId, { automation }),
  );
}

/** `change` returns null to leave the track as it is. */
function withMidiTrack(
  state: ProjectStore,
  trackId: string,
  change: (track: MidiTrack) => MidiTrack | null,
): ProjectStore {
  const track = findMidiTrack(resolveProject(state), trackId);
  if (!track || !change(track)) return state;
  return withChannel(state, trackId, (project) => ({
    ...project,
    tracks: project.tracks.map((other) =>
      other.id === trackId && other.kind === "midi" ? withoutOrphanedCurves(change(other) ?? other) : other,
    ),
  }));
}

/**
 * Changes the settings of a track, a group or another channel. A track that the chat has only
 * staged so far is changed where it waits, and gets no undo step of its own.
 */
function withChannel(
  state: ProjectStore,
  channelId: string,
  fn: (project: Project) => Project,
): ProjectStore {
  return isStagedTrack(state, channelId)
    ? withStagedTracks(state, fn)
    : withCommitted(state, fn);
}

function withCommitted(
  state: ProjectStore,
  fn: (project: Project) => Project,
): ProjectStore {
  const next = withTidyGroups(fn(state.committed));
  if (next === state.committed) return state;
  // An undo step that changes nothing would leave Undo lit with nothing to take back.
  const { selection } = next;
  if (isSameData({ ...next, selection: null }, { ...state.committed, selection: null })) {
    return isSameData(selection, state.committed.selection)
      ? state
      : { ...state, committed: { ...state.committed, selection } };
  }
  return {
    committed: next,
    contentRevision: nextRevision(state),
    past: pushHistory(state.past, state.committed, state.contentRevision),
    future: [],
    preview: state.preview,
  };
}

/**
 * The revision that the next edit makes. Unused so far, also by undone edits, so a saved revision
 * never means two things.
 */
export function nextRevision({
  contentRevision,
  past,
  future,
}: Pick<ProjectStore, "contentRevision" | "past" | "future">): number {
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
  const next = [...past, { project, contentRevision }];
  return next.length > MAX_HISTORY ? next.slice(next.length - MAX_HISTORY) : next;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

