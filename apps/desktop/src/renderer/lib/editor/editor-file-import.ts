import { barBeats } from "@composer/song/time-signature";
import {
  buildImportedAudioApply,
  buildMidiFileApply,
  type ImportPlacement,
} from "@/lib/editor/drop-import-apply";
import { loadAudioDurationBeats } from "@/lib/editor/drop-import-audio";
import {
  createDropImportBatchState,
  recordBatchClipPlacement,
  resolveBatchFileOptions,
} from "@/lib/editor/drop-import-batch";
import type { DropImportOptions } from "@/lib/editor/drop-import-options";
import { fitClipWithinProject } from "@composer/song/clip-edit";
import { startSongFromLoop } from "@/lib/editor/first-loop";
import { alignLoop, readLoop } from "@/lib/editor/match-loop-tempo";
import {
  isImportStale,
  type ImportGuardSnapshot,
} from "@/lib/editor/import-guard";
import { errorMessage } from "@/lib/ipc-error-message";
import { MidiImportError, readMidiFile } from "@/lib/midi/import";
import {
  applyPatches,
  barsToBeats,
  MAX_PROJECT_BARS,
  type Beat,
  type Project,
  type ProjectPatch,
  type StoreAction,
  type TrackId,
} from "@composer/song";
import { classifyImportFileName, type ImportFileKind } from "../../../shared/import-file-types";
import { MAX_PROJECT_TRACKS } from "@composer/song/project-file";
import {
  assertImportBatchSize,
  assertImportFileSize,
  assertDeclaredFileSizeMatches,
  sumFileSizes,
} from "../../../shared/import-limits";
import {
  assertSupportedAudioBytes,
  assertSupportedMidiBytes,
} from "../../../shared/import-file-signatures";
import type {
  ImportedAudioFile,
  ImportedMidiFile,
  ImportContext,
} from "../../../shared/ipc";

export type EditorFileImportDeps = {
  getGuard: () => ImportGuardSnapshot;
  /** The project as it is now, since it can be edited while a file loads. */
  getProject: () => Project;
  dispatch: (action: StoreAction) => void;
  /** Best-effort staged asset cleanup */
  cleanupStagedAsset: (assetPath: string, token: ImportGuardSnapshot) => Promise<void>;
  /** IPC: stage dropped audio bytes. Optional if missing → throw the existing restart message */
  importAudioData?: (
    name: string,
    bytes: Uint8Array,
    context: ImportContext,
  ) => Promise<ImportedAudioFile>;
  importContext: () => ImportContext;
};

export async function cleanupStagedAsset(
  assetPath: string,
  token: ImportGuardSnapshot,
): Promise<void> {
  if (typeof window.composer.files.deleteStagedAsset !== "function") return;
  try {
    await window.composer.files.deleteStagedAsset(assetPath, {
      projectGeneration: token.projectGeneration,
    });
  } catch {
    // Best-effort cleanup for abandoned imports.
  }
}

/** Another project was opened while a file was loading, so there is nowhere to put it. */
export class ImportCancelledError extends Error {
  constructor() {
    super("Import was cancelled because the project changed.");
    this.name = "ImportCancelledError";
  }
}

function assertNotStale(token: ImportGuardSnapshot, deps: EditorFileImportDeps): void {
  if (isImportStale(deps.getGuard(), token)) throw new ImportCancelledError();
}

/** Where an import lands, and the patch that makes room for it if the project is too short. */
function placeImport(
  project: Project,
  startBeat: Beat,
  durationBeats: Beat,
): {
  fitted: { startBeat: Beat; durationBeats: Beat } | null;
  extend: ProjectPatch[];
} {
  const beatsPerBar = barBeats(project.timeSignature);
  const fitted = fitClipWithinProject(
    startBeat,
    durationBeats,
    MAX_PROJECT_BARS,
    beatsPerBar,
  );
  if (!fitted) return { fitted, extend: [] };
  const endBar = (fitted.startBeat + fitted.durationBeats) / beatsPerBar;
  const lengthBars = Math.ceil(endBar - 1e-6);
  return {
    fitted,
    extend:
      lengthBars > project.lengthBars ? [{ type: "extendProject", lengthBars }] : [],
  };
}

function importStartBeat(project: Project, options: DropImportOptions): Beat {
  return (
    options.startBeat ??
    barsToBeats(project.selection.barRange?.startBar ?? 0, project.timeSignature)
  );
}

/** Where a file landed, and what about it the project could not hold. */
export type ImportedFile = { placement: ImportPlacement; caveat: string | null };

/** What to tell the person once an import is over. */
export type ImportReport = { kind: "error" | "info"; message: string };

export function importReport(
  failure: string | null,
  caveats: readonly (string | null)[],
): ImportReport | null {
  const message = [failure, ...caveats].filter((part) => part !== null).join(" ");
  return message ? { kind: failure ? "error" : "info", message } : null;
}

/** One paragraph about a file, from sentences without a subject. */
function describeCaveats(fileName: string, caveats: readonly string[]): string | null {
  if (caveats.length === 0) return null;
  return `"${fileName}" ${caveats.join(" It ")}`;
}

/** Add every track of a MIDI file, as one undo step. */
export function applyImportedMidi(
  imported: ImportedMidiFile,
  options: DropImportOptions,
  token: ImportGuardSnapshot,
  deps: EditorFileImportDeps,
): ImportedFile {
  assertNotStale(token, deps);
  assertSupportedMidiBytes(imported.data, imported.name);

  const project = deps.getProject();
  const startBeat = importStartBeat(project, options);
  const { parts, tempo, timeSignature, caveats } = readMidiFile(imported.data, project, startBeat);
  if (project.tracks.length + parts.length > MAX_PROJECT_TRACKS) {
    throw new MidiImportError(
      `"${imported.name}" has ${parts.length} tracks, and a project can hold ${MAX_PROJECT_TRACKS} in total.`,
    );
  }
  const { fitted, extend } = placeImport(
    { ...project, timeSignature },
    startBeat,
    Math.max(...parts.map((part) => part.durationBeats)),
  );
  if (!fitted) {
    throw new MidiImportError(`"${imported.name}" has no notes to import.`);
  }

  const { patches, selection, placement } = buildMidiFileApply({
    parts,
    fitted,
    options,
    project,
    fileName: imported.name,
  });
  const setTempo: ProjectPatch[] =
    tempo === project.tempo ? [] : [{ type: "setTempo", tempo }];
  const setTimeSignature: ProjectPatch[] =
    timeSignature === project.timeSignature
      ? []
      : [{ type: "setTimeSignature", timeSignature }];
  deps.dispatch({
    type: "COMMIT_PATCHES",
    patches: [...setTempo, ...setTimeSignature, ...extend, ...patches],
  });
  deps.dispatch({ type: "SET_SELECTION", selection });
  return { placement, caveat: describeCaveats(imported.name, caveats) };
}

/** Measure staged audio, and read its tempo and key if it is a loop. */
async function measureImportedAudio(
  imported: ImportedAudioFile,
  { tempo, timeSignature }: Pick<Project, "tempo" | "timeSignature">,
) {
  let durationSeconds: number;
  try {
    durationSeconds = ((await loadAudioDurationBeats(imported.url, tempo)) * 60) / tempo;
  } catch (error) {
    throw new Error(
      `Composer could not read "${imported.name}". Export it as WAV or MP3, then try again.`,
      { cause: error },
    );
  }
  // Matching is a convenience, so audio it cannot read still imports as recorded.
  const loop = await readLoop(
    { name: imported.name, assetPath: imported.assetPath, durationSeconds },
    barBeats(timeSignature),
  ).catch(() => null);
  return { durationSeconds, loop };
}

export async function applyImportedAudio(
  imported: ImportedAudioFile,
  options: DropImportOptions,
  token: ImportGuardSnapshot,
  deps: EditorFileImportDeps,
): Promise<{ trackId: TrackId; startBeat: Beat; durationBeats: Beat }> {
  try {
    const { durationSeconds, loop } = await measureImportedAudio(imported, deps.getProject());
    assertNotStale(token, deps);

    const startSong = loop ? startSongFromLoop(deps.getProject(), loop) : [];
    const project = applyPatches(deps.getProject(), startSong);
    const matched = loop && alignLoop(loop.tempo, loop.durationSeconds, project.tempo);
    const { fitted, extend } = placeImport(
      project,
      importStartBeat(project, options),
      matched?.durationBeats ?? (durationSeconds * project.tempo) / 60,
    );
    if (!fitted) throw new Error(`"${imported.name}" has no sound to import.`);

    const result = buildImportedAudioApply({
      importedName: imported.name,
      assetPath: imported.assetPath,
      fitted,
      alignment: matched?.alignment,
      options,
      tracks: project.tracks,
      selectedTrackIds: project.selection.trackIds,
      selection: project.selection,
    });
    deps.dispatch({ type: "COMMIT_PATCHES", patches: [...startSong, ...extend, ...result.patches] });
    deps.dispatch({ type: "SET_SELECTION", selection: result.selection });
    return result.placement;
  } catch (error) {
    await deps.cleanupStagedAsset(imported.assetPath, token);
    throw error;
  }
}

async function importDroppedFile(
  file: File,
  kind: ImportFileKind,
  options: DropImportOptions,
  token: ImportGuardSnapshot,
  deps: EditorFileImportDeps,
): Promise<ImportedFile> {
  assertImportFileSize(file.size, file.name);
  const bytes = new Uint8Array(await file.arrayBuffer());
  assertDeclaredFileSizeMatches(file.size, bytes.byteLength, file.name);

  if (kind === "midi") {
    return applyImportedMidi({ name: file.name, data: bytes }, options, token, deps);
  }

  assertSupportedAudioBytes(bytes, file.name);
  if (typeof deps.importAudioData !== "function") {
    throw new Error(
      "Audio drop import needs an app restart (preload out of date). Quit and relaunch Composer.",
    );
  }
  const imported = await deps.importAudioData(file.name, bytes, deps.importContext());
  return {
    placement: await applyImportedAudio(imported, options, token, deps),
    caveat: null,
  };
}

/** One message for everything that did not import. */
function importFailureMessage(failures: readonly string[], fileCount: number): string | null {
  const [first] = failures;
  if (!first) return null;
  if (fileCount === 1) return first;
  const count = `${fileCount - failures.length} of ${fileCount} files imported.`;
  const others = failures.length - 1;
  return others === 0
    ? `${count} ${first}`
    : `${count} ${first} ${others} more could not be imported.`;
}

/** Import every file that can be, and report any that cannot or that lost something. */
export async function importDroppedFiles(
  fileList: FileList | File[],
  dropOptions: DropImportOptions,
  deps: EditorFileImportDeps,
  onProgress: (label: string) => void,
): Promise<ImportReport | null> {
  const files = Array.from(fileList);
  const readable = files.filter((file) => classifyImportFileName(file.name));
  try {
    assertImportBatchSize(sumFileSizes(readable), readable.length);
  } catch (error) {
    return { kind: "error", message: errorMessage(error, "Import failed.") };
  }

  const token = deps.getGuard();
  const failures: string[] = [];
  const caveats: (string | null)[] = [];
  let batchState = createDropImportBatchState(dropOptions);
  let importedCount = 0;

  for (const [index, file] of files.entries()) {
    onProgress(
      files.length === 1
        ? `Importing ${file.name}…`
        : `Importing ${index + 1} of ${files.length}: ${file.name}…`,
    );
    const kind = classifyImportFileName(file.name);
    if (!kind) {
      failures.push(
        `Composer can't open "${file.name}". Use WAV, AIFF, MP3, M4A, FLAC, OGG or MIDI.`,
      );
      continue;
    }
    const options = resolveBatchFileOptions(batchState, dropOptions, importedCount, kind);
    try {
      const { placement, caveat } = await importDroppedFile(file, kind, options, token, deps);
      caveats.push(caveat);
      batchState = recordBatchClipPlacement(batchState, { ...placement, kind });
      importedCount += 1;
    } catch (error) {
      if (isImportStale(deps.getGuard(), token)) return null;
      failures.push(errorMessage(error, `"${file.name}" could not be imported.`));
    }
  }

  return importReport(importFailureMessage(failures, files.length), caveats);
}
