import { randomUUID } from "node:crypto";
import { constants } from "node:fs";
import {
  copyFile,
  mkdir,
  readdir,
  readFile,
  realpath,
  rename,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import path from "node:path";
import { mp3DurationMs } from "@composer/ai-music/mp3-delay";
import { z } from "zod";

import { detectAudioSignature } from "../shared/import-file-signatures";
import { extensionOf, isAudioFileName } from "../shared/import-file-types";
import { MUSIC_PROVIDER_IDS, type MusicProviderId } from "../shared/music-provider";
import {
  inferSampleTags,
  type GeneratedSampleDetails,
  type SampleLibraryEntry,
} from "../shared/sample-library";
import { pathExists } from "./path-exists";
import type { ProjectsFolder } from "./projects-folder";
import { readSampleFile, sampleLibraryEntryId } from "./sample-library-service";

const FOLDER_NAME = "Generated";
const MAX_NAME_CHARACTERS = 60;

const detailsSchema = z.object({
  prompt: z.string(),
  providerId: z.enum(MUSIC_PROVIDER_IDS).nullable(),
  durationMs: z.number().nullable(),
  createdAt: z.string().datetime(),
});

export interface GeneratedAudio {
  audio: Uint8Array;
  prompt: string;
  providerId: MusicProviderId;
  /** The same audio in the project. Copying it takes no space on a Mac's disk. */
  sourceFile?: string;
}

/** A hidden file beside each audio file, so that one damaged file can't affect the others. */
function detailsPath(audioPath: string): string {
  return path.join(path.dirname(audioPath), `.${path.basename(audioPath)}.json`);
}

async function readDetails(audioPath: string): Promise<GeneratedSampleDetails> {
  try {
    return detailsSchema.parse(JSON.parse(await readFile(detailsPath(audioPath), "utf8")));
  } catch {
    return {
      prompt: path.parse(audioPath).name,
      providerId: null,
      durationMs: null,
      createdAt: (await stat(audioPath)).mtime.toISOString(),
    };
  }
}

/** Writes a file whole or not at all. */
async function placeFile(
  target: string,
  write: (temporaryPath: string) => Promise<void>,
): Promise<void> {
  const temporaryPath = path.join(path.dirname(target), `.${randomUUID()}.tmp`);
  try {
    await write(temporaryPath);
    await rename(temporaryPath, target);
  } finally {
    await rm(temporaryPath, { force: true });
  }
}

function fileStem(prompt: string): string {
  const safe = prompt
    .normalize("NFC")
    .replace(/[\p{Cc}\s/\\:*?"<>|]+/gu, " ")
    .replace(/^[\s.]+/, "");
  const characters = Array.from(safe);
  const cut = characters.slice(0, MAX_NAME_CHARACTERS).join("");
  // Not in the middle of a word, unless it is the only one.
  const short = characters.length > MAX_NAME_CHARACTERS ? cut.replace(/(?<=\S) \S*$/, "") : cut;
  return short.replace(/[\s.,]+$/, "") || "Generated audio";
}

async function freeFileName(folder: string, stem: string, extension: string): Promise<string> {
  let name = `${stem}.${extension}`;
  for (let next = 2; await pathExists(path.join(folder, name)); next += 1) {
    name = `${stem} ${next}.${extension}`;
  }
  return name;
}

async function readEntry(root: string, fileName: string): Promise<SampleLibraryEntry> {
  const absolutePath = path.join(root, fileName);
  const generated = await readDetails(absolutePath);
  return {
    id: sampleLibraryEntryId(absolutePath),
    name: generated.prompt,
    absolutePath,
    relativePath: fileName,
    rootPath: root,
    tags: inferSampleTags(generated.prompt),
    extension: extensionOf(fileName),
    generated,
  };
}

/** Leaves out what can't be read, so that it can't get in the way of other samples. */
async function listFolder(folder: string): Promise<SampleLibraryEntry[]> {
  try {
    const root = await realpath(folder);
    const files = await readdir(root, { withFileTypes: true });
    const entries = await Promise.allSettled(
      files
        .filter((file) => file.isFile() && !file.name.startsWith(".") && isAudioFileName(file.name))
        .map((file) => readEntry(root, file.name)),
    );
    return entries.flatMap((entry) => (entry.status === "fulfilled" ? [entry.value] : []));
  } catch {
    return []; // Nothing was generated yet, or its drive is disconnected.
  }
}

/** Audio generated in any project, kept in one folder that outlives the projects. */
export class GeneratedLibrary {
  private writes: Promise<void> = Promise.resolve();

  constructor(
    private readonly projectsFolder: Pick<ProjectsFolder, "prepare" | "locations">,
    private readonly onChange: () => void,
  ) {}

  /** One at a time, so that two files can't take the same name. */
  keep(generation: GeneratedAudio): Promise<void> {
    const kept = this.writes.then(() => this.write(generation));
    this.writes = kept.catch(() => undefined);
    return kept;
  }

  /** Newest first. */
  async list(): Promise<SampleLibraryEntry[]> {
    const locations = await this.projectsFolder.locations();
    const entries = await Promise.all(
      locations.map((location) => listFolder(path.join(location, FOLDER_NAME))),
    );
    const createdAt = ({ generated }: SampleLibraryEntry) => Date.parse(generated!.createdAt);
    return entries.flat().sort((a, b) => createdAt(b) - createdAt(a));
  }

  /** Null if the entry is not one of these. */
  async readFile(entryId: string): Promise<{ name: string; data: Uint8Array } | null> {
    const entry = (await this.list()).find(({ id }) => id === entryId);
    return entry ? readSampleFile(entry.absolutePath) : null;
  }

  private async write({ audio, prompt, providerId, sourceFile }: GeneratedAudio): Promise<void> {
    const folder = path.join(await this.projectsFolder.prepare(), FOLDER_NAME);
    await mkdir(folder, { recursive: true });
    const extension = detectAudioSignature(audio) ?? "mp3";
    const fileName = await freeFileName(folder, fileStem(prompt), extension);
    const audioPath = path.join(folder, fileName);
    const details: GeneratedSampleDetails = {
      prompt: prompt.replace(/\s+/g, " ").trim() || path.parse(fileName).name,
      providerId,
      durationMs: mp3DurationMs(audio),
      createdAt: new Date().toISOString(),
    };
    // First, so that the audio is never listed without them.
    await placeFile(detailsPath(audioPath), (temporaryPath) =>
      writeFile(temporaryPath, JSON.stringify(details, null, 2), "utf8"),
    );
    await placeFile(audioPath, async (temporaryPath) => {
      const copied =
        sourceFile !== undefined &&
        (await copyFile(sourceFile, temporaryPath, constants.COPYFILE_FICLONE).then(
          () => true,
          () => false, // The project may have closed meanwhile.
        ));
      if (!copied) await writeFile(temporaryPath, audio);
    });
    this.onChange();
  }
}
