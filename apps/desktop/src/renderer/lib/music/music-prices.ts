import * as listPrices from "@composer/ai-music/music-provider";
import type { MusicProviderId } from "@composer/ai-music/music-provider";

import { paysWithCredits } from "@/hooks/credits";

type MusicJob = Parameters<typeof listPrices.musicPrice>[1];

/** Only Lyria can be paid with credits. ElevenLabs always uses the user's own key. */
const inCredits = (providerId: MusicProviderId) => providerId === "lyria" && paysWithCredits();

/** What a job costs whoever asks for it: credits, or about how much on their own key. */
export const musicPrice = (providerId: MusicProviderId, job?: MusicJob) =>
  listPrices.musicPrice(providerId, { ...job, inCredits: inCredits(providerId) });

/** Says which service did a job, and what it cost where that is known. */
export const madeWith = (providerId: MusicProviderId, job?: MusicJob) =>
  listPrices.madeWith(providerId, { ...job, inCredits: inCredits(providerId) });
