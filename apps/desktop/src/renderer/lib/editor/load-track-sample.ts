import {
  hasDrumPads,
  normalizeTrackName,
  withTrackSample,
  type Project,
  type TrackId,
} from "@composer/song";
import type { ImportedAudioFile } from "../../../shared/ipc";
import { ImportCancelledError, type EditorFileImportDeps } from "./editor-file-import";
import { isImportStale, type ImportGuardSnapshot } from "./import-guard";
import { DEFAULT_PITCH, findSamplePitch, KEYS_INSTRUMENT_ID } from "./sampler-tracks";

/** Where a sample goes on a track. */
export type SampleTarget = {
  trackId: TrackId;
  /**
   * The pad of a drum kit, or the key that plays the sound as recorded. Null puts it on all keys,
   * with the recorded one found by listening.
   */
  pitch: number | null;
};

function findOpenTrack(project: Project, trackId: TrackId) {
  const track = project.tracks.find(({ id }) => id === trackId);
  return track?.kind === "midi" && !track.locked ? track : null;
}

/** Puts staged audio on a track's keys, or removes its file again if that fails. */
export async function loadTrackSample(
  imported: ImportedAudioFile,
  target: SampleTarget,
  token: ImportGuardSnapshot,
  deps: EditorFileImportDeps,
): Promise<void> {
  const { name: fileName, assetPath } = imported;
  try {
    const heard = await findSamplePitch({ assetPath }).catch((error: unknown) => {
      throw new Error(
        `Composer could not read "${fileName}". Export it as WAV or MP3, then try again.`,
        { cause: error },
      );
    });
    if (isImportStale(deps.getGuard(), token)) throw new ImportCancelledError();
    const track = findOpenTrack(deps.getProject(), target.trackId);
    if (!track) throw new Error(`"${fileName}" was not loaded, because its track is gone or locked.`);

    const sample = {
      name: normalizeTrackName(fileName.replace(/\.[^.]+$/, "")) ?? "Sample",
      assetPath,
      pitch: target.pitch ?? heard ?? DEFAULT_PITCH,
    };
    const leavesPads = hasDrumPads(track) && target.pitch === null;
    deps.dispatch({
      type: "SET_TRACK_SAMPLES",
      trackId: track.id,
      samples: leavesPads ? [sample] : withTrackSample(track, sample),
      ...(leavesPads && { instrumentId: KEYS_INSTRUMENT_ID }),
    });
  } catch (error) {
    await deps.cleanupStagedAsset(assetPath, token.projectGeneration);
    throw error;
  }
}
