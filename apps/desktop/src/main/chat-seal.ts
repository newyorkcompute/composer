import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";

import { placeFile } from "./place-file";

const FILENAME = "chat-seal.json";

const sealFileSchema = z.object({
  version: z.literal(1),
  key: z.string().regex(/^[\w-]{43}$/),
  /** The songs from before chats were sealed. Their chats are taken as the user's own. */
  olderSongs: z.array(z.string()),
});
type SealFile = z.infer<typeof sealFileSchema>;

/**
 * Marks the chats that this Composer saved. A song's folder can come from someone else, and a chat
 * in it could hold requests that the user never made. It carries no seal made with this computer's key.
 */
export class ChatSeal {
  private readonly file: string;
  private loading: Promise<SealFile> | null = null;

  constructor(
    private readonly userDataDirectory: string,
    private readonly listOlderSongs: () => Promise<string[]>,
  ) {
    this.file = path.join(userDataDirectory, FILENAME);
  }

  async sign(contents: string): Promise<string> {
    const { key } = await this.load();
    return createHmac("sha256", key).update(contents).digest("base64url");
  }

  /** `seal` comes from the chat's file, so it can be anything. */
  async isOwn(directory: string, contents: string, seal: unknown): Promise<boolean> {
    if (typeof seal === "string") {
      const given = Buffer.from(seal);
      const expected = Buffer.from(await this.sign(contents));
      return given.length === expected.length && timingSafeEqual(given, expected);
    }
    // Only Composer itself writes in there, such as a new song that has no folder yet.
    const fromUserData = path.relative(this.userDataDirectory, directory);
    if (!fromUserData.startsWith("..") && !path.isAbsolute(fromUserData)) return true;
    return (await this.load()).olderSongs.includes(path.resolve(directory));
  }

  /** Called at launch, before a song opens, so that the songs from before are known. */
  load(): Promise<SealFile> {
    this.loading ??= this.readOrCreate();
    return this.loading;
  }

  private async readOrCreate(): Promise<SealFile> {
    let isFirst: boolean;
    let isUnreadable: boolean;
    try {
      return sealFileSchema.parse(JSON.parse(await readFile(this.file, "utf8")));
    } catch (error) {
      const { code } = error as NodeJS.ErrnoException;
      isFirst = code === "ENOENT";
      isUnreadable = code !== undefined && !isFirst;
    }
    const created: SealFile = {
      version: 1,
      key: randomBytes(32).toString("base64url"),
      olderSongs: isFirst ? (await this.listOlderSongs()).map((folder) => path.resolve(folder)) : [],
    };
    // The key in there may still be good, and every chat depends on it.
    if (isUnreadable) return created;
    try {
      await mkdir(this.userDataDirectory, { recursive: true });
      await placeFile(this.file, (temporaryPath) =>
        writeFile(temporaryPath, JSON.stringify(created), { encoding: "utf8", mode: 0o600 }),
      );
    } catch (error) {
      // Chats still save. After a restart, Composer asks about them.
      console.error("Could not keep the key for chats:", error);
    }
    return created;
  }
}
