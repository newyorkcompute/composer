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
/** Beside the audio, so that the prompts move along with it. */
const DETAILS_FILENAME = ".generated.json";
const MAX_NAME_CHARACTERS = 60;

const detailsFileSchema = z.object({
  version: z.literal(1),
  files: z.record(
    z.string(),
    z.object({
      prompt: z.string(),
      providerId: z.enum(MUSIC_PROVIDER_IDS).nullable(),
      durationMs: z.number().nullable(),
      createdAt: z.string().datetime(),
    }),
  ),
});

type DetailsByFile = Record<string, GeneratedSampleDetails>;

export interface GeneratedAudio {
  audio: Uint8Array;
  prompt: string;
  providerId: MusicProviderId;
  /** The same audio in the project. Copying it takes no space on a Mac's disk. */
  sourceFile?: string;
}

async function readDetails(folder: string): Promise<DetailsByFile> {
  try {
    const contents = await readFile(path.join(folder, DETAILS_FILENAME), "utf8");
    return detailsFileSchema.parse(JSON.parse(contents)).files;
  } catch {
    // The audio is still listed, under its file names.
    return {};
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

async function listFolder(folder: string): Promise<SampleLibraryEntry[]> {
  let root: string;
  try {
    root = await realpath(folder);
  } catch {
    return []; // Nothing was generated yet, or its drive is disconnected.
  }
  const [files, details] = await Promise.all([
    readdir(root, { withFileTypes: true }),
    readDetails(root),
  ]);
  return Promise.all(
    files
      .filter((file) => file.isFile() && !file.name.startsWith(".") && isAudioFileName(file.name))
      .map(async ({ name: fileName }): Promise<SampleLibraryEntry> => {
        const absolutePath = path.join(root, fileName);
        const generated = details[fileName] ?? {
          prompt: path.parse(fileName).name,
          providerId: null,
          durationMs: null,
          createdAt: (await stat(absolutePath)).mtime.toISOString(),
        };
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
      }),
  );
}

/** Audio generated in any project, kept in one folder that outlives the projects. */
export class GeneratedLibrary {
  private writes: Promise<void> = Promise.resolve();

  constructor(
    private readonly projectsFolder: Pick<ProjectsFolder, "prepare" | "locations">,
    private readonly onChange: () => void,
  ) {}

  /** One at a time, so that two files can't take the same name or drop each other's details. */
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
    await placeFile(path.join(folder, fileName), async (temporaryPath) => {
      const copied =
        sourceFile !== undefined &&
        (await copyFile(sourceFile, temporaryPath, constants.COPYFILE_FICLONE).then(
          () => true,
          () => false, // The project may have closed meanwhile.
        ));
      if (!copied) await writeFile(temporaryPath, audio);
    });

    const files: DetailsByFile = {
      ...(await readDetails(folder)),
      [fileName]: {
        prompt: prompt.replace(/\s+/g, " ").trim() || path.parse(fileName).name,
        providerId,
        durationMs: mp3DurationMs(audio),
        createdAt: new Date().toISOString(),
      },
    };
    await placeFile(path.join(folder, DETAILS_FILENAME), (temporaryPath) =>
      writeFile(temporaryPath, JSON.stringify({ version: 1, files }, null, 2), "utf8"),
    );
    this.onChange();
  }
}
