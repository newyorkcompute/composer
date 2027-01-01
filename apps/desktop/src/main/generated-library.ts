import { constants } from "node:fs";
import {
  copyFile,
  mkdir,
  readdir,
  readFile,
  realpath,
  stat,
  writeFile,
} from "node:fs/promises";
import path from "node:path";
import { mp3DurationMs } from "@composer/ai-music/mp3-delay";
import { z } from "zod";

import { detectAudioSignature } from "../shared/import-file-signatures";
import { extensionOf, isAudioFileName } from "../shared/import-file-types";
import { MUSIC_PROVIDER_IDS, type MusicProviderId } from "@composer/ai-music/music-provider";
import {
  inferSampleTags,
  nameGeneratedSamples,
  type GeneratedSampleDetails,
  type SampleLibraryEntry,
} from "../shared/sample-library";
import { readAudioDurationMs } from "./audio-duration";
import { pathExists } from "./path-exists";
import { placeFile } from "./place-file";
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

type DurationLookup = (audioPath: string) => Promise<number | null>;

async function readEntry(
  root: string,
  fileName: string,
  durationOf: DurationLookup,
): Promise<SampleLibraryEntry> {
  const absolutePath = path.join(root, fileName);
  const details = await readDetails(absolutePath);
  const generated = {
    ...details,
    durationMs: details.durationMs ?? (await durationOf(absolutePath)),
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
}

/** Leaves out what can't be read, so that it can't get in the way of other samples. */
async function listFolder(folder: string, durationOf: DurationLookup): Promise<SampleLibraryEntry[]> {
  try {
    const root = await realpath(folder);
    const files = await readdir(root, { withFileTypes: true });
    const entries = await Promise.allSettled(
      files
        .filter((file) => file.isFile() && !file.name.startsWith(".") && isAudioFileName(file.name))
        .map((file) => readEntry(root, file.name, durationOf)),
    );
    return entries.flatMap((entry) => (entry.status === "fulfilled" ? [entry.value] : []));
  } catch {
    return []; // Nothing was generated yet, or its drive is disconnected.
  }
}

/** Audio generated in any project, kept in one folder that outlives the projects. */
export class GeneratedLibrary {
  private writes: Promise<void> = Promise.resolve();
  /** By path and time of change, for files whose details have no length, so that each is read only once. */
  private readonly durations = new Map<string, Promise<number | null>>();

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

  private readonly durationOf: DurationLookup = async (audioPath) => {
    const key = `${(await stat(audioPath)).mtimeMs} ${audioPath}`;
    const known = this.durations.get(key) ?? readAudioDurationMs(audioPath);
    this.durations.set(key, known);
    return known;
  };

  /** Newest first. */
  async list(): Promise<SampleLibraryEntry[]> {
    const locations = await this.projectsFolder.locations();
    const entries = await Promise.all(
      locations.map((location) => listFolder(path.join(location, FOLDER_NAME), this.durationOf)),
    );
    const createdAt = ({ generated }: SampleLibraryEntry) => Date.parse(generated!.createdAt);
    return nameGeneratedSamples(entries.flat().sort((a, b) => createdAt(b) - createdAt(a)));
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
