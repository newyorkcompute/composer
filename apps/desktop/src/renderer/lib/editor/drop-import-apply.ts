import type { AudioClipAlignment } from "@composer/desktop/shared/audio-clip-alignment";
import {
  createClipId,
  createEmptyAudioTrack,
  createEmptyMidiTrack,
  DEFAULT_AUDIO_CLIP_FIELDS,
  type AudioClip,
  type Beat,
  type MidiClip,
  type ProjectPatch,
  type Selection,
  type TrackId,
} from "@/lib/project";
import type { DropImportOptions } from "./drop-import-options";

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

export function buildImportedAudioApply(args: {
  importedName: string;
  assetPath: string;
  fitted: { startBeat: Beat; durationBeats: Beat };
  /** Set when the audio is a loop matched to the project tempo. */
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
    name: importedName.replace(/\.[^.]+$/, ""),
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
