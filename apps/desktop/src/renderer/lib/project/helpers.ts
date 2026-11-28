import { addSectionToProject } from "./section-mutations";
import type {
  AudioClip,
  AudioTrack,
  Bar,
  Beat,
  ClipId,
  MidiClip,
  MidiNote,
  MidiTrack,
  NoteId,
  Project,
  ProjectPatch,
  ProjectStore,
  PreviewTake,
  SectionId,
  TimeSignature,
  Track,
  TrackId,
} from "./types";
import { defaultInstrumentIdForTrackName } from "@composer/desktop/shared/instruments";
import {
  cloneTrackInserts,
  createDefaultTrackInserts,
  trackInsertsPlaybackSignature,
} from "@composer/desktop/shared/track-inserts";
import {
  cloneTrackAutomation,
  createDefaultTrackAutomation,
  trackAutomationPlaybackSignature,
} from "@composer/desktop/shared/track-automation";
import {
  barPositionAtBeat,
  beatsAtBar,
  createDefaultMeterMap,
  createDefaultTempoMap,
  projectLengthBeats,
  type MeterMap,
  type TempoMap,
} from "@composer/desktop/shared/tempo-meter-map";

function getActiveTakeFromStore(state: ProjectStore): PreviewTake | null {
  if (!state.preview) return null;
  return (
    state.preview.takes.find((t) => t.id === state.preview!.activeTakeId) ?? null
  );
}

function isMeterMap(meter: TimeSignature | MeterMap): meter is MeterMap {
  return Array.isArray(meter);
}

/** Bar→beat using a constant meter or the project meter map. */
export function barsToBeats(bar: Bar, meter: TimeSignature | MeterMap): Beat {
  if (isMeterMap(meter)) return beatsAtBar(meter, bar);
  return bar * meter.beatsPerBar;
}

/** Beat→bar (fractional) using a constant meter or the project meter map. */
export function beatsToBars(beat: Beat, meter: TimeSignature | MeterMap): Bar {
  if (isMeterMap(meter)) return barPositionAtBeat(meter, beat);
  return beat / meter.beatsPerBar;
}

export function barRangeToBeatRange(
  startBar: Bar,
  endBar: Bar,
  meter: TimeSignature | MeterMap,
): { startBeat: Beat; endBeat: Beat } {
  return {
    startBeat: barsToBeats(startBar, meter),
    endBeat: barsToBeats(endBar, meter),
  };
}

/** Project end beat using the meter map (falls back to constant origin meter). */
export function projectEndBeatFromMaps(project: {
  lengthBars: Bar;
  timeSignature: TimeSignature;
  meterMap?: MeterMap;
}): Beat {
  const meterMap =
    project.meterMap ?? createDefaultMeterMap(project.timeSignature);
  return projectLengthBeats(project.lengthBars, meterMap);
}

export function ensureProjectTempoMeterMaps<T extends {
  tempo: number;
  timeSignature: TimeSignature;
  tempoMap?: TempoMap;
  meterMap?: MeterMap;
}>(project: T): T & { tempoMap: TempoMap; meterMap: MeterMap } {
  return {
    ...project,
    tempoMap: project.tempoMap ?? createDefaultTempoMap(project.tempo),
    meterMap: project.meterMap ?? createDefaultMeterMap(project.timeSignature),
  };
}

export function findTrack(project: Project, trackId: TrackId): Track | undefined {
  return project.tracks.find((t) => t.id === trackId);
}

export function findMidiTrack(project: Project, trackId: TrackId): MidiTrack | undefined {
  const track = findTrack(project, trackId);
  return track?.kind === "midi" ? track : undefined;
}

export function findMidiClip(
  project: Project,
  trackId: TrackId,
  clipId: ClipId,
): MidiClip | undefined {
  const track = findMidiTrack(project, trackId);
  return track?.clips.find((c) => c.id === clipId);
}

/** Locate a MIDI clip by id across all tracks. */
export function findMidiClipById(
  project: Project,
  clipId: ClipId,
): { trackId: TrackId; clip: MidiClip } | undefined {
  for (const track of project.tracks) {
    if (track.kind !== "midi") continue;
    const clip = track.clips.find((candidate) => candidate.id === clipId);
    if (clip) return { trackId: track.id, clip };
  }
  return undefined;
}

export function findAudioTrack(project: Project, trackId: TrackId): AudioTrack | undefined {
  const track = findTrack(project, trackId);
  return track?.kind === "audio" ? track : undefined;
}

export function findAudioClip(
  project: Project,
  trackId: TrackId,
  clipId: ClipId,
): AudioClip | undefined {
  const track = findAudioTrack(project, trackId);
  return track?.clips.find((c) => c.id === clipId);
}

export function cloneProject(project: Project): Project {
  return structuredClone(project) as Project;
}

export function applyPatches(
  project: Project,
  patches: readonly ProjectPatch[],
): Project {
  let next = cloneProject(project);
  for (const patch of patches) {
    next = applyPatch(next, patch);
  }
  return next;
}

export function applyPatch(project: Project, patch: ProjectPatch): Project {
  switch (patch.type) {
    case "addMidiTrack":
      return { ...project, tracks: [...project.tracks, patch.track] };
    case "addAudioTrack":
      return { ...project, tracks: [...project.tracks, patch.track] };
    case "addAudioClip":
      return mapAudioTrack(project, patch.trackId, (track) => ({
        ...track,
        clips: [...track.clips, patch.clip],
      }));
    case "addMidiClip":
      return mapMidiTrack(project, patch.trackId, (track) => ({
        ...track,
        clips: [...track.clips, patch.clip],
      }));
    case "replaceMidiClip":
      return mapMidiTrack(project, patch.trackId, (track) => ({
        ...track,
        clips: track.clips.map((c) => (c.id === patch.clipId ? patch.clip : c)),
      }));
    case "replaceAudioClip":
      return mapAudioTrack(project, patch.trackId, (track) => ({
        ...track,
        clips: track.clips.map((c) => (c.id === patch.clipId ? patch.clip : c)),
      }));
    case "removeMidiClip": {
      const clip = findMidiClip(project, patch.trackId, patch.clipId);
      const next = mapMidiTrack(project, patch.trackId, (track) => ({
        ...track,
        clips: track.clips.filter((c) => c.id !== patch.clipId),
      }));
      if (!clip) return next;
      return {
        ...next,
        selection: selectionAfterClipRemoval(project, clip),
      };
    }
    case "removeAudioClip": {
      const clip = findAudioClip(project, patch.trackId, patch.clipId);
      const next = mapAudioTrack(project, patch.trackId, (track) => ({
        ...track,
        clips: track.clips.filter((c) => c.id !== patch.clipId),
      }));
      if (!clip) return next;
      return {
        ...next,
        selection: selectionAfterClipRemoval(project, clip),
      };
    }
    case "setMidiClipNotes":
      return mapMidiTrack(project, patch.trackId, (track) => ({
        ...track,
        clips: track.clips.map((c) =>
          c.id === patch.clipId ? { ...c, notes: [...patch.notes] } : c,
        ),
      }));
    case "setClipColor": {
      const recolor = <T extends MidiClip | AudioClip>(clip: T): T => {
        if (clip.id !== patch.clipId) return clip;
        if (patch.color === null) {
          const { color: _color, ...rest } = clip;
          return rest as T;
        }
        return { ...clip, color: patch.color };
      };
      if (findMidiTrack(project, patch.trackId)) {
        return mapMidiTrack(project, patch.trackId, (track) => ({
          ...track,
          clips: track.clips.map(recolor),
        }));
      }
      return mapAudioTrack(project, patch.trackId, (track) => ({
        ...track,
        clips: track.clips.map(recolor),
      }));
    }
    case "addSection": {
      const next = addSectionToProject(project, patch.section);
      return next ?? project;
    }
    case "setTrackMute":
      return {
        ...project,
        tracks: project.tracks.map((track) =>
          track.id === patch.trackId ? { ...track, mute: patch.mute } : track,
        ),
      };
    default: {
      const _exhaustive: never = patch;
      return _exhaustive;
    }
  }
}

function mapMidiTrack(
  project: Project,
  trackId: TrackId,
  fn: (track: MidiTrack) => MidiTrack,
): Project {
  return {
    ...project,
    tracks: project.tracks.map((track) => {
      if (track.id !== trackId || track.kind !== "midi") return track;
      return fn(track);
    }),
  };
}

function mapAudioTrack(
  project: Project,
  trackId: TrackId,
  fn: (track: AudioTrack) => AudioTrack,
): Project {
  return {
    ...project,
    tracks: project.tracks.map((track) => {
      if (track.id !== trackId || track.kind !== "audio") return track;
      return fn(track);
    }),
  };
}

export function createNoteId(prefix = "note"): NoteId {
  return `${prefix}-${crypto.randomUUID()}`;
}

export function createClipId(prefix = "clip"): ClipId {
  return `${prefix}-${crypto.randomUUID()}`;
}

export function createTrackId(prefix = "trk"): TrackId {
  return `${prefix}-${crypto.randomUUID()}`;
}

export function createSectionId(prefix = "section"): SectionId {
  return `${prefix}-${crypto.randomUUID()}`;
}

export function createEmptyMidiTrack(name: string): MidiTrack {
  return {
    id: createTrackId(),
    name,
    kind: "midi",
    instrumentId: defaultInstrumentIdForTrackName(name),
    mute: false,
    solo: false,
    volume: 0.85,
    pan: 0,
    locked: false,
    inserts: createDefaultTrackInserts(),
    automation: createDefaultTrackAutomation(),
    clips: [],
  };
}

/** Trim, reject empty names, and cap length. Returns null when the result would be empty. */
export function normalizeTrackName(name: string): string | null {
  const trimmed = name.trim();
  if (!trimmed) return null;
  return trimmed.slice(0, MAX_TRACK_NAME_LENGTH);
}

export { MAX_SECTION_NAME_LENGTH, normalizeSectionName } from "./section-mutations";

export function selectionAfterClipRemoval(
  project: Project,
  removedClip: MidiClip | AudioClip,
): Project["selection"] {
  const removedNoteIds = new Set<NoteId>();
  if ("notes" in removedClip) {
    for (const note of removedClip.notes) {
      removedNoteIds.add(note.id);
    }
  }

  return {
    trackIds: project.selection.trackIds,
    clipIds: project.selection.clipIds.filter((id) => id !== removedClip.id),
    noteIds: project.selection.noteIds.filter((id) => !removedNoteIds.has(id)),
    barRange: project.selection.barRange,
  };
}

export function selectionAfterTrackRemoval(
  project: Project,
  removedTrack: Track,
): Project["selection"] {
  const removedClipIds = new Set(removedTrack.clips.map((c) => c.id));
  const removedNoteIds = new Set<NoteId>();
  if (removedTrack.kind === "midi") {
    for (const clip of removedTrack.clips) {
      for (const note of clip.notes) {
        removedNoteIds.add(note.id);
      }
    }
  }

  return {
    trackIds: project.selection.trackIds.filter((id) => id !== removedTrack.id),
    clipIds: project.selection.clipIds.filter((id) => !removedClipIds.has(id)),
    noteIds: project.selection.noteIds.filter((id) => !removedNoteIds.has(id)),
    barRange: project.selection.barRange,
  };
}

export function createEmptyAudioTrack(name: string): AudioTrack {
  return {
    id: createTrackId(),
    name,
    kind: "audio",
    mute: false,
    solo: false,
    volume: 0.85,
    pan: 0,
    locked: false,
    inserts: createDefaultTrackInserts(),
    automation: createDefaultTrackAutomation(),
    clips: [],
  };
}

export const MAX_TRACK_NAME_LENGTH = 80;

/**
 * Copy a track for paste/move while giving inserts and automation a fresh nested object graph.
 *
 * Clip copy/paste does not include track-level automation; only track clone helpers copy lanes.
 */
export function copyTrackWithFreshInserts<T extends Track>(track: T): T {
  return {
    ...track,
    inserts: cloneTrackInserts(track.inserts),
    automation: cloneTrackAutomation(track.automation),
  };
}

export function sortNotes(notes: readonly MidiNote[]): MidiNote[] {
  return notes.toSorted((a, b) => a.startBeat - b.startBeat || a.pitch - b.pitch);
}

export function notesInBeatRange(
  notes: readonly MidiNote[],
  startBeat: Beat,
  endBeat: Beat,
): MidiNote[] {
  return notes.filter(
    (n) => n.startBeat < endBeat && n.startBeat + n.durationBeats > startBeat,
  );
}

const TOOL_TRACK_HINTS: Record<string, readonly string[]> = {
  generateDrums: ["drum"],
  generateBass: ["bass", "sub"],
  generateChords: ["chord", "pad", "stab"],
  generateMelodyContinuation: ["lead", "melody", "hook"],
};

export class NoMidiTrackError extends Error {
  constructor() {
    super("No MIDI tracks in project. Add a MIDI track first.");
    this.name = "NoMidiTrackError";
  }
}

/** Pick a MIDI track for generation: semantic name, then selection, then first MIDI track. */
export function resolveMidiTrackForTool(
  project: Project,
  tool: string,
  selectedTrackIds: readonly TrackId[],
): MidiTrack {
  const midiTracks = project.tracks.filter((t): t is MidiTrack => t.kind === "midi");
  if (midiTracks.length === 0) {
    throw new NoMidiTrackError();
  }

  const hints = TOOL_TRACK_HINTS[tool] ?? [];
  for (const hint of hints) {
    const match = midiTracks.find((t) => t.name.toLowerCase().includes(hint));
    if (match) return match;
  }

  const midiTracksById = new Map(midiTracks.map((track) => [track.id, track]));
  for (const id of selectedTrackIds) {
    const track = midiTracksById.get(id);
    if (track) return track;
  }

  return midiTracks[0];
}

export function findMidiTrackByName(project: Project, name: string): MidiTrack | undefined {
  const lower = name.toLowerCase();
  const track = project.tracks.find(
    (t): t is MidiTrack => t.kind === "midi" && t.name.toLowerCase() === lower,
  );
  return track;
}

export function isPreviewOnlyClip(
  store: ProjectStore,
  trackId: TrackId,
  clipId: ClipId,
): boolean {
  const inCommittedMidi =
    findMidiTrack(store.committed, trackId)?.clips.some((c) => c.id === clipId) ?? false;
  const inCommittedAudio =
    findAudioTrack(store.committed, trackId)?.clips.some((c) => c.id === clipId) ?? false;
  if (inCommittedMidi || inCommittedAudio) return false;
  if (!store.preview) return false;
  const take = getActiveTakeFromStore(store);
  if (!take) return false;
  return take.patches.some((patch) => {
    if (patch.type === "addMidiClip" && patch.clip.id === clipId) return true;
    if (patch.type === "replaceMidiClip" && patch.clip.id === clipId) return true;
    if (patch.type === "addAudioClip" && patch.clip.id === clipId) return true;
    if (patch.type === "replaceAudioClip" && patch.clip.id === clipId) return true;
    return false;
  });
}

export function projectPlaybackFingerprint(store: ProjectStore): string {
  const take = getActiveTakeFromStore(store);
  return JSON.stringify({
    id: store.committed.id,
    // Live mix fields are omitted so balancing and M/S changes do not stop playback.
    tracks: store.committed.tracks.map(
      ({
        volume: _volume,
        pan: _pan,
        mute: _mute,
        solo: _solo,
        inserts: _inserts,
        automation: _automation,
        ...track
      }) => track,
    ),
    previewTakeId: take?.id ?? null,
    previewPatches: take?.patches ?? null,
  });
}

function projectPlaybackPreviewKey(store: ProjectStore): string {
  if (!store.preview) return "";
  return JSON.stringify({
    activeTakeId: store.preview.activeTakeId,
    takes: store.preview.takes.map((take) => ({
      id: take.id,
      patches: take.patches,
    })),
  });
}

/** Stable key for full playback reload; bumps on content/tempo/preview, not mix or selection. */
export function projectPlaybackContentLoadKey(store: ProjectStore): string {
  const { committed } = store;
  return JSON.stringify({
    id: committed.id,
    tempo: committed.tempo,
    tempoMap: committed.tempoMap,
    lengthBars: committed.lengthBars,
    timeSignature: committed.timeSignature,
    meterMap: committed.meterMap,
    tracks: committed.tracks.map(
      ({
        volume: _volume,
        pan: _pan,
        mute: _mute,
        solo: _solo,
        inserts: _inserts,
        automation: _automation,
        ...track
      }) => track,
    ),
    preview: projectPlaybackPreviewKey(store),
  });
}

/** Stable key for automation schedule updates; bumps on lane/point edits, not tempo. */
export function projectPlaybackAutomationLoadKey(store: ProjectStore): string {
  const { committed } = store;
  return JSON.stringify({
    tracks: committed.tracks.map(({ id, automation }) => ({
      id,
      automation: trackAutomationPlaybackSignature(automation),
    })),
  });
}

/** Stable key for live mix updates; bumps on master/track volume, pan, mute, solo, inserts, and automation. */
export function projectPlaybackMixLoadKey(store: ProjectStore): string {
  const { committed } = store;
  return JSON.stringify({
    masterVolume: committed.masterVolume,
    automation: projectPlaybackAutomationLoadKey(store),
    tracks: committed.tracks.map(({ id, volume, pan, mute, solo, inserts }) => ({
      id,
      volume,
      pan,
      mute,
      solo,
      inserts: trackInsertsPlaybackSignature(inserts),
    })),
  });
}

/** @deprecated Prefer {@link projectPlaybackContentLoadKey} or {@link projectPlaybackMixLoadKey}. */
export function projectPlaybackLoadKey(store: ProjectStore): string {
  return projectPlaybackContentLoadKey(store);
}
