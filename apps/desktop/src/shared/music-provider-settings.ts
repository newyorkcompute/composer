import { z } from "zod";

import { MUSIC_PROVIDER_IDS } from "@composer/ai-music/music-provider";

export const musicProviderIdSchema = z.enum(MUSIC_PROVIDER_IDS);
