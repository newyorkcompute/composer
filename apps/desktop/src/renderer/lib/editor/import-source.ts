import { assertSupportedAudioBytes } from "../../../shared/import-file-signatures";
import { classifyImportFileName } from "../../../shared/import-file-types";
import {
  assertDeclaredFileSizeMatches,
  assertImportFileSize,
} from "../../../shared/import-limits";
import type { ImportContext, ImportedAudioFile } from "../../../shared/ipc";
import { LIBRARY_SAMPLE_MIME } from "../../../shared/sample-library";
import {
  SPLICE_SOUND_MIME,
  spliceSoundRefSchema,
  type SpliceSoundRef,
} from "../../../shared/splice";

type ComposerFiles = Window["composer"]["files"];

/** A sound from the browser. */
type BrowserSound =
  | { kind: "library"; entryId: string }
  | { kind: "splice"; sound: SpliceSoundRef };

/** Something dragged into the window that can be imported. */
export type ImportSource = BrowserSound | { kind: "files"; files: FileList };

/** One sound, dragged in or still to be picked in a file dialog. */
export type SoundSource = BrowserSound | { kind: "file"; file: File } | { kind: "dialog" };

export function isImportDrag(types: readonly string[]): boolean {
  return (
    types.includes("Files") ||
    types.includes(LIBRARY_SAMPLE_MIME) ||
    types.includes(SPLICE_SOUND_MIME)
  );
}

/** What was dropped. The browser only tells this while it handles the drop. */
export function readImportSource(
  data: Pick<DataTransfer, "getData" | "files">,
): ImportSource | null {
  const entryId = data.getData(LIBRARY_SAMPLE_MIME);
  if (entryId) return { kind: "library", entryId };
  const sound = data.getData(SPLICE_SOUND_MIME);
  if (sound) return { kind: "splice", sound: spliceSoundRefSchema.parse(JSON.parse(sound)) };
  return data.files.length > 0 ? { kind: "files", files: data.files } : null;
}

/** The sound that was dropped, or null for several files or a MIDI file. */
export function readSoundSource(
  data: Pick<DataTransfer, "getData" | "files">,
): SoundSource | null {
  const source = readImportSource(data);
  if (source?.kind !== "files") return source;
  const [file, ...others] = source.files;
  return file && others.length === 0 && classifyImportFileName(file.name) === "audio"
    ? { kind: "file", file }
    : null;
}

/** Splice asked for a plan before a download. */
export class SplicePlanNeededError extends Error {
  constructor() {
    super("Splice needs an active plan with credits to download this sound.");
    this.name = "SplicePlanNeededError";
  }
}

/** Copies a sound into the project's files. Null if the file dialog was closed without a pick. */
export async function stageSound(
  source: SoundSource,
  context: ImportContext,
  showProgress: (label: string) => void,
): Promise<ImportedAudioFile | null> {
  switch (source.kind) {
    case "dialog": {
      const imported = await window.composer.files.importAudio();
      if (imported) showProgress(`Importing ${imported.name}…`);
      return imported;
    }
    case "file":
      showProgress(`Importing ${source.file.name}…`);
      return stageAudioFile(source.file, context, window.composer.files.importAudioData);
    case "library":
      if (typeof window.composer.library?.importEntry !== "function") {
        throw new Error("Sample library import is unavailable. Restart Composer.");
      }
      showProgress("Importing sample…");
      return window.composer.library.importEntry(source.entryId, context);
    case "splice": {
      showProgress(`Downloading ${source.sound.name} from Splice…`);
      const imported = await window.composer.splice.importSound(source.sound, context);
      if ("needsPlan" in imported) throw new SplicePlanNeededError();
      return imported;
    }
  }
}

export async function readImportFile(file: File): Promise<Uint8Array> {
  assertImportFileSize(file.size, file.name);
  const bytes = new Uint8Array(await file.arrayBuffer());
  assertDeclaredFileSizeMatches(file.size, bytes.byteLength, file.name);
  return bytes;
}

/** Checks an audio file from outside Composer and copies it into the project's files. */
export async function stageAudioFile(
  file: File,
  context: ImportContext,
  importAudioData: ComposerFiles["importAudioData"] | undefined,
): Promise<ImportedAudioFile> {
  const bytes = await readImportFile(file);
  assertSupportedAudioBytes(bytes, file.name);
  if (typeof importAudioData !== "function") {
    throw new Error(
      "Audio drop import needs an app restart (preload out of date). Quit and relaunch Composer.",
    );
  }
  return importAudioData(file.name, bytes, context);
}
