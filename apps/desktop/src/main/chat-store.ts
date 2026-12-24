import { cp, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";

import type { Project } from "../renderer/lib/project";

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

export { storedChatSchema, type StoredChat };

const CHAT_FILENAME = "chat.json";
const MAX_SERIALIZED_BYTES = 5 * 1024 * 1024;
/** How many requests the song can go back to. Each keeps a copy of the song, without its audio. */
const MAX_CHECKPOINTS = 50;

type InProjectFolder = <T>(task: (directory: string) => Promise<T>) => Promise<T>;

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

  save(chat: StoredChat): Promise<boolean> {
    return this.inProjectFolder(async (directory) => {
      const isSaved = await this.write(directory, chat);
      if (isSaved) {
        const requests = [...chat.messages, ...(chat.undone?.messages ?? [])].filter(
          ({ role }) => role === "user",
        );
        await deleteCheckpointsExcept(
          directory,
          requests.slice(-MAX_CHECKPOINTS).map(({ id }) => id),
        );
      }
      return isSaved;
    });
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
      raw = await readFile(filePath, "utf8");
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

  private async write(projectDirectory: string, chat: StoredChat): Promise<boolean> {
    const validation = storedChatSchema.safeParse(chat);
    if (!validation.success) {
      console.warn("Chat save rejected: invalid stored chat shape.");
      return false;
    }

    const contents = JSON.stringify(validation.data, null, 2);
    if (Buffer.byteLength(contents, "utf8") > MAX_SERIALIZED_BYTES) {
      console.warn(
        `Chat save rejected: serialized size exceeds ${MAX_SERIALIZED_BYTES} bytes.`,
      );
      return false;
    }

    const filePath = path.join(projectDirectory, CHAT_FILENAME);
    const temporaryPath = `${filePath}.tmp`;
    await writeFile(temporaryPath, contents, "utf8");
    await rename(temporaryPath, filePath);
    return true;
  }
}
