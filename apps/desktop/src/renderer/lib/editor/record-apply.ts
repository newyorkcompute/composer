import {
  buildImportedAudioApply,
  buildImportedMidiApply,
} from "@/lib/editor/drop-import-apply";
import { fitClipWithinProject } from "@/lib/editor/clip-edit";
import {
  createClipId,
  type Beat,
  type MidiNote,
  type Project,
  type ProjectPatch,
  type Selection,
  type TrackId,
} from "@/lib/project";
import type { ImportedAudioFile } from "../../../shared/ipc";
import { planRecordingTakeFolder } from "@composer/desktop/shared/take-folders";

export type RecordingKind = "audio" | "midi";

function appendRecordingTakeFolderPatches(
  committed: Project,
  trackId: TrackId,
  clip: { id: string; startBeat: Beat; durationBeats: Beat },
  patches: ProjectPatch[],
): void {
  const track = committed.tracks.find((entry) => entry.id === trackId);
  if (!track) {
    return;
  }

  const folder = planRecordingTakeFolder({
    folders: track.takeFolders,
    clips: track.clips.map((entry) => ({
      id: entry.id,
      startBeat: entry.startBeat,
      durationBeats: entry.durationBeats,
    })),
    newClipId: clip.id,
    startBeat: clip.startBeat,
    durationBeats: clip.durationBeats,
  });

  if (folder) {
    patches.push({ type: "upsertTakeFolder", trackId, folder });
  }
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

export function audioSampleCountToDurationBeats(
  sampleCount: number,
  sampleRate: number,
  tempo: number,
): Beat {
  return ((sampleCount / sampleRate) * tempo) / 60;
}

export function buildRecordedAudioApply(args: {
  committed: Project;
  imported: ImportedAudioFile;
  startBeat: Beat;
  durationBeats: Beat;
  selection: Selection;
  preferTrackId?: TrackId;
}): {
  patches: ProjectPatch[];
  selection: Selection;
  placement: { trackId: TrackId; startBeat: Beat; durationBeats: Beat };
} {
  const { committed, imported, startBeat, durationBeats, selection } = args;
  const fitted = fitClipWithinProject(
    startBeat,
    durationBeats,
    committed.lengthBars,
    committed.timeSignature.beatsPerBar,
  );
  if (!fitted) {
    throw new Error("Recorded audio does not fit in the project timeline.");
  }

  const result = buildImportedAudioApply({
    importedName: imported.name,
    assetPath: imported.assetPath,
    fitted,
    options: { startBeat, preferTrackId: args.preferTrackId },
    tracks: committed.tracks,
    selectedTrackIds: args.preferTrackId ? [args.preferTrackId] : [],
    selection,
  });

  appendRecordingTakeFolderPatches(committed, result.trackId, result.clip, result.patches);

  return result;
}

export function buildRecordedMidiApply(args: {
  committed: Project;
  notes: readonly MidiNote[];
  startBeat: Beat;
  clipName?: string;
  selection: Selection;
  preferTrackId?: TrackId;
}): {
  patches: ProjectPatch[];
  selection: Selection;
  placement: { trackId: TrackId; startBeat: Beat; durationBeats: Beat };
} {
  const { committed, notes, startBeat, selection } = args;
  const clipName = args.clipName ?? "Recording";

  const relativeNotes = notes.map((note) => ({
    ...note,
    startBeat: note.startBeat - startBeat,
  }));

  const endBeat = relativeNotes.reduce(
    (max, note) => Math.max(max, note.startBeat + note.durationBeats),
    0,
  );
  const durationBeats = Math.max(
    committed.timeSignature.beatsPerBar,
    endBeat,
  );

  const parsedClip = {
    id: createClipId("record"),
    trackId: "pending-record-track",
    name: clipName,
    startBeat,
    durationBeats,
    locked: false,
    notes: relativeNotes,
  };

  const fitted = fitClipWithinProject(
    startBeat,
    durationBeats,
    committed.lengthBars,
    committed.timeSignature.beatsPerBar,
  );
  if (!fitted) {
    throw new Error("Recorded MIDI does not fit in the project timeline.");
  }

  const result = buildImportedMidiApply({
    parsedClip,
    fitted,
    options: { startBeat, preferTrackId: args.preferTrackId },
    tracks: committed.tracks,
    selectedTrackIds: args.preferTrackId ? [args.preferTrackId] : [],
    selection,
    fileName: `${clipName}.mid`,
  });

  appendRecordingTakeFolderPatches(committed, result.trackId, result.clip, result.patches);

  return result;
}
