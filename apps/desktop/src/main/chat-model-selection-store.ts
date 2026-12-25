import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";

import {
  chatEffortSchema,
  chatProviderIdSchema,
  type ChatModelChoice,
} from "@composer/desktop/shared/chat-provider";

const storedChoiceSchema = z.object({
  activeProviderId: chatProviderIdSchema,
  // Missing from files saved when only the provider could be picked.
  modelId: z.string().optional(),
  // One it does not know is dropped, so the model is still remembered.
  effort: chatEffortSchema.optional().catch(undefined),
});

export type StoredChatModelChoice = Pick<ChatModelChoice, "providerId"> &
  Partial<Pick<ChatModelChoice, "modelId" | "effort">>;

/** Remembers which chat model and effort the user picked. */
export class ChatModelSelectionStore {
  constructor(private readonly filePath: string) {}

  /** Undefined until the user picks one. */
  async get(): Promise<StoredChatModelChoice | undefined> {
    try {
      const { activeProviderId, modelId, effort } = storedChoiceSchema.parse(
        JSON.parse(await readFile(this.filePath, "utf8")),
      );
      return { providerId: activeProviderId, modelId, effort };
    } catch {
      return undefined;
    }
  }

  async set({ providerId, modelId, effort }: ChatModelChoice): Promise<void> {
    await mkdir(path.dirname(this.filePath), { recursive: true });
    await writeFile(
      this.filePath,
      JSON.stringify({ version: 1, activeProviderId: providerId, modelId, effort }),
      "utf8",
    );
  }
}
