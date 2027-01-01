import { applyPatches, type Project, type StoreAction } from "@composer/song";
import { beatsToDurationSeconds } from "@composer/song/audio-clip-alignment";
import { MAX_PROJECT_TRACKS } from "@composer/song/project-file";
import { loadAudioDurationBeats } from "@/lib/editor/drop-import-audio";
import { buildRecordedAudioApply, makeRoomPatches, recordingFileName } from "@/lib/editor/record-apply";
import { cleanupStagedAsset } from "@/lib/music/cleanup-staged-asset";

interface AddHumOptions {
  startBeat: number;
  projectGeneration: number;
  /** The song as it is now, since it can change while the recording is saved. */
  getProject: () => Project;
  isCancelled: () => boolean;
  dispatch: (action: StoreAction) => void;
}

/** Saves a recording from the chat on a track of its own, and returns the id of its clip. */
export async function addHum(
  wav: Uint8Array,
  { startBeat, projectGeneration, getProject, isCancelled, dispatch }: AddHumOptions,
): Promise<string> {
  if (getProject().tracks.length >= MAX_PROJECT_TRACKS) {
    throw new Error(`A song can have up to ${MAX_PROJECT_TRACKS} tracks.`);
  }
  const file = await window.composer.files.importAudioData(recordingFileName("Hum", getProject()), wav, {
    projectGeneration,
  });
  try {
    const { tempo } = getProject();
    const measured = await loadAudioDurationBeats(file.url, tempo);
    if (isCancelled()) throw new Error("The recording was cancelled.");
    const sourceSeconds = beatsToDurationSeconds(measured, tempo);
    const project = getProject();
    const durationBeats = (sourceSeconds * project.tempo) / 60;
    const room = makeRoomPatches(project, startBeat + durationBeats);
    const { clip, patches, selection } = buildRecordedAudioApply({
      committed: applyPatches(project, room),
      imported: { ...file, sourceSeconds },
      startBeat,
      durationBeats,
      selection: project.selection,
    });
    dispatch({ type: "COMMIT_PATCHES", patches: [...room, ...patches] });
    dispatch({ type: "SET_SELECTION", selection });
    return clip.id;
  } catch (failure) {
    await cleanupStagedAsset(file.assetPath, projectGeneration);
    throw failure;
  }
}
