import * as listPrices from "@composer/ai-music/music-provider";
import type { MusicProviderId } from "@composer/ai-music/music-provider";

import { paysWithCredits } from "@/hooks/credits";
import { getMusicProviderSelectionSnapshot } from "@/hooks/music-provider-selection";

type MusicJob = Parameters<typeof listPrices.musicPrice>[1];

/** Credits pay for Lyria, and for new ElevenLabs songs of people who have no key of their own. */
const inCredits = (providerId: MusicProviderId) =>
  paysWithCredits() &&
  (providerId === "lyria" || getMusicProviderSelectionSnapshot().newSongsOnlyIds.includes(providerId));

/** What a job costs whoever asks for it: credits, or about how much on their own key. */
export const musicPrice = (providerId: MusicProviderId, job?: MusicJob) =>
  listPrices.musicPrice(providerId, { ...job, inCredits: inCredits(providerId) });

/** Says which service did a job, and what it cost where that is known. */
export const madeWith = (providerId: MusicProviderId, job?: MusicJob) =>
  listPrices.madeWith(providerId, { ...job, inCredits: inCredits(providerId) });
