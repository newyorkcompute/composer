import { z } from "zod";

import { MUSIC_PROVIDER_IDS } from "./music-provider";

export const musicProviderIdSchema = z.enum(MUSIC_PROVIDER_IDS);
