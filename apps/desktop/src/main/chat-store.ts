import { cp, rm, writeFile } from "node:fs/promises";
import path from "node:path";

import type { Project } from "@composer/song";

import {
  storedChatSchema,
  type LoadedChat,
  type StoredChat,
} from "../shared/chat-file";
import {
  CHECKPOINTS_DIRECTORY,
  deleteCheckpointsExcept,
  listCheckpoints,
  readCheckpoint,
  writeCheckpoint,
} from "./chat-checkpoints";
import { readOwnFile } from "./own-files";
import { placeFile } from "./place-file";

export { storedChatSchema, type StoredChat };

const CHAT_FILENAME = "chat.json";
/** How many requests the song can go back to. Each keeps a copy of the song, without its audio. */
const MAX_CHECKPOINTS = 50;

type InProjectFolder = <T>(
  task: (directory: string) => Promise<T>,
  projectGeneration?: number,
) => Promise<T>;

/** Copies the chat along with its project, over that of a project it replaces. */
export async function copyChatFiles(from: string, to: string): Promise<void> {
  if (path.resolve(from) === path.resolve(to)) return;
  for (const name of [CHAT_FILENAME, CHECKPOINTS_DIRECTORY]) {
    const target = path.join(to, name);
    await rm(target, { recursive: true, force: true });
    await cp(path.join(from, name), target, { recursive: true }).catch(
      (error: NodeJS.ErrnoException) => {
        if (error.code !== "ENOENT") throw error;
      },
    );
  }
}

export class ChatStore {
  constructor(private readonly inProjectFolder: InProjectFolder) {}

  load(): Promise<LoadedChat | null> {
    return this.inProjectFolder(async (directory) => {
      const chat = await this.read(directory);
      return chat && { ...chat, checkpointIds: await listCheckpoints(directory) };
    });
  }

  /** Fails if the project from `projectGeneration` is no longer the open one. */
  save(chat: StoredChat, projectGeneration: number): Promise<void> {
    return this.inProjectFolder(async (directory) => {
      await this.write(directory, chat);
      const requests = [...chat.messages, ...(chat.undone?.messages ?? [])].filter(
        ({ role }) => role === "user",
      );
      await deleteCheckpointsExcept(
        directory,
        requests.slice(-MAX_CHECKPOINTS).map(({ id }) => id),
      );
    }, projectGeneration);
  }

  saveCheckpoint(id: string, project: Project): Promise<void> {
    return this.inProjectFolder((directory) => writeCheckpoint(directory, id, project));
  }

  loadCheckpoint(id: string): Promise<Project | null> {
    return this.inProjectFolder((directory) => readCheckpoint(directory, id));
  }

  private async read(projectDirectory: string): Promise<StoredChat | null> {
    const filePath = path.join(projectDirectory, CHAT_FILENAME);
    let raw: string;
    try {
      raw = await readOwnFile(filePath);
    } catch {
      return null;
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return null;
    }

    const result = storedChatSchema.safeParse(parsed);
    if (!result.success) return null;
    return result.data;
  }

  /** Keeps the whole chat, however long it is. */
  private write(projectDirectory: string, chat: StoredChat): Promise<void> {
    return placeFile(path.join(projectDirectory, CHAT_FILENAME), (temporaryPath) =>
      writeFile(temporaryPath, JSON.stringify(chat), "utf8"),
    );
  }
}
