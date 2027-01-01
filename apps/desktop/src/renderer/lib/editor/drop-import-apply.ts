import type { AudioClipAlignment } from "@composer/song/audio-clip-alignment";
import { instrumentIdForMidiFileTrack, isDrumKitId } from "@composer/song/instruments";
import type { MidiFilePart } from "@/lib/midi/import";
import {
  createClipId,
  createEmptyAudioTrack,
  createEmptyMidiTrack,
  DEFAULT_AUDIO_CLIP_FIELDS,
  normalizeTrackName,
  type AudioClip,
  type Beat,
  type MidiClip,
  type Project,
  type ProjectPatch,
  type Selection,
  type TrackId,
} from "@composer/song";
import type { DropImportOptions } from "./drop-import-options";

/** Where a file landed. The track is left out when the file is spread over several. */
export type ImportPlacement = { trackId?: TrackId; startBeat: Beat; durationBeats: Beat };

/** Resolve which track to use for an import, or undefined to create a new one. */
export function resolveImportTrackId(
  options: DropImportOptions,
  kind: "midi" | "audio",
  tracks: ReadonlyArray<{ id: string; kind: string }>,
  selectedTrackIds: ReadonlyArray<string>,
): string | undefined {
  if (options.forceNewTrack) {
    return undefined;
  }
  if (options.preferTrackId !== undefined) {
    if (options.plannedTrackKind === kind) {
      return options.preferTrackId;
    }
    const preferred = tracks.find(
      (track) => track.id === options.preferTrackId && track.kind === kind,
    );
    return preferred?.id;
  }
  return selectedTrackIds.find((id) => {
    const track = tracks.find((entry) => entry.id === id);
    return track?.kind === kind;
  });
}

/**
 * After MIDI has been parsed + fitted, build patches/clip/placement.
 * Still calls createEmptyMidiTrack when needed (ID generation OK).
 */
export function buildImportedMidiApply(args: {
  parsedClip: MidiClip;
  fitted: { startBeat: Beat; durationBeats: Beat };
  options: DropImportOptions;
  tracks: ReadonlyArray<{ id: string; kind: string }>;
  selectedTrackIds: ReadonlyArray<string>;
  selection: Selection;
  fileName: string;
}): {
  trackId: TrackId;
  clip: MidiClip;
  patches: ProjectPatch[];
  selection: Selection;
  placement: { trackId: TrackId; startBeat: Beat; durationBeats: Beat };
} {
  const {
    parsedClip,
    fitted,
    options,
    tracks,
    selectedTrackIds,
    selection,
    fileName,
  } = args;

  let trackId = resolveImportTrackId(options, "midi", tracks, selectedTrackIds);

  const clip: MidiClip = {
    ...parsedClip,
    trackId: trackId ?? parsedClip.trackId,
    startBeat: fitted.startBeat,
    durationBeats: fitted.durationBeats,
  };

  const patches: ProjectPatch[] = [];

  if (!trackId) {
    const track = createEmptyMidiTrack(fileName.replace(/\.(mid|midi)$/i, ""));
    trackId = track.id;
    clip.trackId = trackId;
    patches.push({ type: "addMidiTrack", track });
  }

  patches.push({ type: "addMidiClip", trackId, clip });

  const newSelection: Selection = {
    ...selection,
    trackIds: [trackId],
    clipIds: [clip.id],
    noteIds: [],
  };

  return {
    trackId,
    clip,
    patches,
    selection: newSelection,
    placement: {
      trackId,
      startBeat: clip.startBeat,
      durationBeats: clip.durationBeats,
    },
  };
}

/**
 * Place a MIDI file. A single part can join the track it was aimed at, and several
 * parts each get a new track, lined up at the same beat.
 */
export function buildMidiFileApply(args: {
  parts: readonly MidiFilePart[];
  /** Room for the longest part. */
  fitted: { startBeat: Beat; durationBeats: Beat };
  options: DropImportOptions;
  project: Project;
  fileName: string;
}): {
  patches: ProjectPatch[];
  selection: Selection;
  placement: ImportPlacement;
} {
  const { parts, fitted, options, project, fileName } = args;
  const fileTitle =
    normalizeTrackName(fileName.replace(/\.(mid|midi)$/i, "")) ?? "Imported MIDI";
  const createClip = (part: MidiFilePart, trackId: TrackId): MidiClip => ({
    id: createClipId("import"),
    trackId,
    name: part.name ?? fileTitle,
    startBeat: fitted.startBeat,
    durationBeats: Math.min(part.durationBeats, fitted.durationBeats),
    locked: false,
    notes: part.notes,
  });
  const select = (clips: readonly MidiClip[]): Selection => ({
    ...project.selection,
    trackIds: clips.map((clip) => clip.trackId),
    clipIds: clips.map((clip) => clip.id),
    noteIds: [],
  });

  const onlyPart = parts.length === 1 ? parts[0] : undefined;
  const targetTrackId = onlyPart && resolveMidiPartTrackId(onlyPart, options, project);
  if (onlyPart && targetTrackId) {
    const clip = createClip(onlyPart, targetTrackId);
    return {
      patches: [{ type: "addMidiClip", trackId: targetTrackId, clip }],
      selection: select([clip]),
      placement: { ...fitted, trackId: targetTrackId },
    };
  }

  const tracks = parts.map((part) => {
    const name = onlyPart ? fileTitle : (part.name ?? fileTitle);
    const track = createEmptyMidiTrack(name);
    return {
      ...track,
      instrumentId: instrumentIdForMidiFileTrack({ ...part, name }),
      clips: [createClip(part, track.id)],
    };
  });
  return {
    patches: tracks.map((track) => ({ type: "addMidiTrack", track })),
    selection: select(tracks.flatMap((track) => track.clips)),
    placement: { ...fitted, trackId: onlyPart && tracks[0].id },
  };
}

/** The existing track a part should join. Drums only join a track that plays drums. */
function resolveMidiPartTrackId(
  part: MidiFilePart,
  options: DropImportOptions,
  { tracks, selection }: Project,
): TrackId | undefined {
  const trackId = resolveImportTrackId(options, "midi", tracks, selection.trackIds);
  if (!part.isDrums) return trackId;
  const track = tracks.find(({ id }) => id === trackId);
  return track?.kind === "midi" && isDrumKitId(track.instrumentId) ? trackId : undefined;
}

export function buildImportedAudioApply(args: {
  importedName: string;
  assetPath: string;
  fitted: { startBeat: Beat; durationBeats: Beat };
  /** How the audio follows the tempo. Without one, it keeps its speed. */
  alignment?: AudioClipAlignment;
  options: DropImportOptions;
  tracks: ReadonlyArray<{ id: string; kind: string }>;
  selectedTrackIds: ReadonlyArray<string>;
  selection: Selection;
}): {
  trackId: TrackId;
  clip: AudioClip;
  patches: ProjectPatch[];
  selection: Selection;
  placement: { trackId: TrackId; startBeat: Beat; durationBeats: Beat };
} {
  const {
    importedName,
    assetPath,
    fitted,
    alignment,
    options,
    tracks,
    selectedTrackIds,
    selection,
  } = args;

  let trackId = resolveImportTrackId(options, "audio", tracks, selectedTrackIds);

  const clip: AudioClip = {
    id: createClipId("audio"),
    trackId: trackId ?? "pending-import-track",
    name: normalizeTrackName(importedName.replace(/\.[^.]+$/, "")) ?? "Imported audio",
    startBeat: fitted.startBeat,
    durationBeats: fitted.durationBeats,
    assetPath,
    locked: false,
    ...DEFAULT_AUDIO_CLIP_FIELDS,
    ...(alignment ? { alignment } : {}),
    ...(options.generationMetadata
      ? { generationMetadata: options.generationMetadata }
      : {}),
  };

  const patches: ProjectPatch[] = [];

  if (!trackId) {
    const track = createEmptyAudioTrack(clip.name);
    trackId = track.id;
    clip.trackId = trackId;
    patches.push({ type: "addAudioTrack", track });
  }

  patches.push({ type: "addAudioClip", trackId, clip });

  const newSelection: Selection = {
    ...selection,
    trackIds: [trackId],
    clipIds: [clip.id],
    noteIds: [],
  };

  return {
    trackId,
    clip,
    patches,
    selection: newSelection,
    placement: {
      trackId,
      startBeat: clip.startBeat,
      durationBeats: clip.durationBeats,
    },
  };
}
