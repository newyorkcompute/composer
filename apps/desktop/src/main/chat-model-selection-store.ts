import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";

import {
  chatProviderIdSchema,
  type ChatModelChoice,
} from "@composer/desktop/shared/chat-provider";

const storedChoiceSchema = z.object({
  activeProviderId: chatProviderIdSchema,
  // Missing from files saved when only the provider could be picked.
  modelId: z.string().optional(),
});

export type StoredChatModelChoice = Pick<ChatModelChoice, "providerId"> &
  Partial<Pick<ChatModelChoice, "modelId">>;

/** Remembers which chat model the user picked. */
export class ChatModelSelectionStore {
  constructor(private readonly filePath: string) {}

  /** Undefined until the user picks one. */
  async get(): Promise<StoredChatModelChoice | undefined> {
    try {
      const { activeProviderId, modelId } = storedChoiceSchema.parse(
        JSON.parse(await readFile(this.filePath, "utf8")),
      );
      return { providerId: activeProviderId, modelId };
    } catch {
      return undefined;
    }
  }

  async set({ providerId, modelId }: ChatModelChoice): Promise<void> {
    await mkdir(path.dirname(this.filePath), { recursive: true });
    await writeFile(
      this.filePath,
      JSON.stringify({ version: 1, activeProviderId: providerId, modelId }),
      "utf8",
    );
  }
}
