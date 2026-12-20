import { z } from "zod";

import {
  MUSIC_PROVIDER_IDS,
  type MusicProviderId,
} from "./music-provider";

export const musicProviderIdSchema = z.enum(MUSIC_PROVIDER_IDS);

export interface MusicProviderSettingsStatus {
  activeProviderId: MusicProviderId;
}
