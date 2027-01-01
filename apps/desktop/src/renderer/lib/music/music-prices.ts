import * as listPrices from "@composer/ai-music/music-provider";
import type { MusicProviderId } from "@composer/ai-music/music-provider";

import { paysWithCredits } from "@/hooks/credits";
import { getMusicProviderSelectionSnapshot } from "@/hooks/music-provider-selection";
import type { AiPayment } from "../../../shared/credits";

type MusicJob = Parameters<typeof listPrices.musicPrice>[1];

/** Credits pay for Lyria, and for new ElevenLabs songs of people who have no key of their own. */
const isOnCredits = (providerId: MusicProviderId, newSongsOnlyIds: readonly MusicProviderId[]) =>
  providerId === "lyria" || newSongsOnlyIds.includes(providerId);

const inCredits = (providerId: MusicProviderId) =>
  paysWithCredits() && isOnCredits(providerId, getMusicProviderSelectionSnapshot().newSongsOnlyIds);

/** What new music from a service costs, such as "10 credits a song", in what pays for it. */
export const musicRate = (
  providerId: MusicProviderId,
  payment: AiPayment | undefined,
  newSongsOnlyIds: readonly MusicProviderId[],
) =>
  listPrices.musicRate(providerId, {
    inCredits: payment === "credits" && isOnCredits(providerId, newSongsOnlyIds),
  });

/** What a job costs whoever asks for it: credits, or about how much on their own key. */
export const musicPrice = (providerId: MusicProviderId, job?: MusicJob) =>
  listPrices.musicPrice(providerId, { ...job, inCredits: inCredits(providerId) });

/** Says which service did a job, and what it cost where that is known. */
export const madeWith = (providerId: MusicProviderId, job?: MusicJob) =>
  listPrices.madeWith(providerId, { ...job, inCredits: inCredits(providerId) });
