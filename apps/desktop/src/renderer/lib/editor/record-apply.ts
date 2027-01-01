import { alignAtNaturalSpeed } from "@composer/song/audio-clip-alignment";
import { barBeats } from "@composer/song/time-signature";
import {
  buildImportedAudioApply,
  buildImportedMidiApply,
} from "@/lib/editor/drop-import-apply";
import { extendProjectPatches, fitClipWithinProject, projectEndBeat } from "@composer/song/clip-edit";
import {
  createClipId,
  MAX_PROJECT_BARS,
  type AudioClip,
  type Beat,
  type MidiNote,
  type Project,
  type ProjectPatch,
  type Selection,
  type TrackId,
} from "@composer/song";
import type { ImportedAudioFile } from "../../../shared/ipc";

/** A recording that was saved, and its length. */
export type RecordedFile = ImportedAudioFile & { sourceSeconds: number };

export type RecordingKind = "audio" | "midi";

/** The clip and a new track take this name, so it counts up like the names of tracks. */
export function recordingFileName(title: string, { tracks }: Project): string {
  const taken = new Set(tracks.flatMap(({ name, clips }) => [name, ...clips.map((clip) => clip.name)]));
  let number = 1;
  while (taken.has(`${title} ${number}`)) number += 1;
  return `${title} ${number}.wav`;
}

/** Makes the song reach `endBeat`, or as near as the longest song allows. */
export function makeRoomPatches(project: Project, endBeat: number): ProjectPatch[] {
  const longestSong = projectEndBeat(MAX_PROJECT_BARS, barBeats(project.timeSignature));
  return extendProjectPatches(project, Math.min(endBeat, longestSong));
}

export function resolveRecordingTargetKind(
  tracks: ReadonlyArray<{ id: string; kind: string }>,
  selectedTrackIds: ReadonlyArray<string>,
): RecordingKind {
  const selectedTrackId = resolveRecordingTargetTrackId(tracks, selectedTrackIds);
  if (!selectedTrackId) return "audio";
  const track = tracks.find((entry) => entry.id === selectedTrackId);
  return track?.kind === "midi" ? "midi" : "audio";
}

export function resolveRecordingTargetTrackId(
  tracks: ReadonlyArray<{ id: string; kind: string }>,
  selectedTrackIds: ReadonlyArray<string>,
): string | undefined {
  return selectedTrackIds.find((trackId) => {
    const track = tracks.find((entry) => entry.id === trackId);
    return track?.kind === "audio" || track?.kind === "midi";
  });
}

export function buildRecordedAudioApply(args: {
  committed: Project;
  imported: RecordedFile;
  startBeat: Beat;
  durationBeats: Beat;
  selection: Selection;
  preferTrackId?: TrackId;
}): {
  clip: AudioClip;
  patches: ProjectPatch[];
  selection: Selection;
  placement: { trackId: TrackId; startBeat: Beat; durationBeats: Beat };
} {
  const { committed, imported, startBeat, durationBeats, selection } = args;
  const fitted = fitClipWithinProject(
    startBeat,
    durationBeats,
    committed.lengthBars,
    barBeats(committed.timeSignature),
  );
  if (!fitted) {
    throw new Error("Recorded audio does not fit in the project timeline.");
  }

  return buildImportedAudioApply({
    importedName: imported.name,
    assetPath: imported.assetPath,
    fitted,
    alignment: alignAtNaturalSpeed("stretch", imported.sourceSeconds, committed.tempo),
    options: { startBeat, preferTrackId: args.preferTrackId },
    tracks: committed.tracks,
    selectedTrackIds: args.preferTrackId ? [args.preferTrackId] : [],
    selection,
  });
}

export function buildRecordedMidiApply(args: {
  committed: Project;
  notes: readonly MidiNote[];
  startBeat: Beat;
  /** Where the clip ends at the earliest. A bar after its start unless given. */
  endBeat?: Beat;
  clipName?: string;
  selection: Selection;
  preferTrackId?: TrackId;
}): {
  patches: ProjectPatch[];
  selection: Selection;
  placement: { trackId: TrackId; startBeat: Beat; durationBeats: Beat };
} {
  const { committed, notes, selection } = args;
  const clipName = args.clipName ?? "Recording";

  // With the cycle on, a take can wrap round to before the beat it started on.
  const startBeat = Math.min(args.startBeat, ...notes.map((note) => note.startBeat));
  const endBeat = Math.max(
    args.endBeat ?? startBeat + barBeats(committed.timeSignature),
    ...notes.map((note) => note.startBeat + note.durationBeats),
  );
  const durationBeats = endBeat - startBeat;

  const parsedClip = {
    id: createClipId("record"),
    trackId: "pending-record-track",
    name: clipName,
    startBeat,
    durationBeats,
    locked: false,
    notes: [...notes],
  };

  const fitted = fitClipWithinProject(
    startBeat,
    durationBeats,
    committed.lengthBars,
    barBeats(committed.timeSignature),
  );
  if (!fitted) {
    throw new Error("Recorded MIDI does not fit in the project timeline.");
  }

  return buildImportedMidiApply({
    parsedClip,
    fitted,
    options: { startBeat, preferTrackId: args.preferTrackId },
    tracks: committed.tracks,
    selectedTrackIds: args.preferTrackId ? [args.preferTrackId] : [],
    selection,
    fileName: `${clipName}.mid`,
  });
}
