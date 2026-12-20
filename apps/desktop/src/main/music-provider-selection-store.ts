import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import {
  DEFAULT_MUSIC_PROVIDER_ID,
  type MusicProviderId,
} from "@composer/desktop/shared/music-provider";
import { musicProviderIdSchema } from "@composer/desktop/shared/music-provider-settings";

export const MUSIC_PROVIDER_SELECTION_FILENAME = "music-provider-selection.json";

type StoredSelection = {
  version: 1;
  activeProviderId: MusicProviderId;
};

export class MusicProviderSelectionStore {
  private readonly filePath: string;

  constructor(userDataDirectory: string) {
    this.filePath = path.join(
      userDataDirectory,
      MUSIC_PROVIDER_SELECTION_FILENAME,
    );
  }

  async get(): Promise<MusicProviderId> {
    try {
      const raw = await readFile(this.filePath, "utf8");
      const parsed = JSON.parse(raw) as Partial<StoredSelection>;
      return musicProviderIdSchema.parse(parsed.activeProviderId);
    } catch {
      return DEFAULT_MUSIC_PROVIDER_ID;
    }
  }

  async set(providerId: MusicProviderId): Promise<MusicProviderId> {
    const activeProviderId = musicProviderIdSchema.parse(providerId);
    await mkdir(path.dirname(this.filePath), { recursive: true });
    const document: StoredSelection = { version: 1, activeProviderId };
    await writeFile(this.filePath, JSON.stringify(document), "utf8");
    return activeProviderId;
  }
}
