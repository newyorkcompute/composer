import { barBeats } from "@composer/desktop/shared/time-signature";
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

export type RecordingKind = "audio" | "midi";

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
    barBeats(committed.timeSignature),
  );
  if (!fitted) {
    throw new Error("Recorded audio does not fit in the project timeline.");
  }

  return buildImportedAudioApply({
    importedName: imported.name,
    assetPath: imported.assetPath,
    fitted,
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
