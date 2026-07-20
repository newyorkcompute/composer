import { readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";

import {
  storedChatSchema,
  type StoredChat,
} from "../shared/chat-file";

export { storedChatSchema, type StoredChat };

const CHAT_FILENAME = "chat.json";
const MAX_SERIALIZED_BYTES = 5 * 1024 * 1024;

export class ChatStore {
  constructor(
    private readonly getProjectDirectory: () => string | null,
  ) {}

  async load(): Promise<StoredChat | null> {
    const projectDirectory = this.getProjectDirectory();
    if (!projectDirectory) return null;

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

  async save(chat: StoredChat): Promise<boolean> {
    const projectDirectory = this.getProjectDirectory();
    if (!projectDirectory) return false;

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
