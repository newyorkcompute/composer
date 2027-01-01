import { creditsPayElevenLabs } from "@/lib/ai/elevenlabs-song";
import { creditBalance, requireAccountId } from "@/lib/ai/metering";
import { answer } from "@/lib/ai/refusal";
import { canPublishSongs } from "@/lib/songs/settings";

/** What the person who asks can still spend, whether ElevenLabs takes it, and whether they can publish songs. */
export const GET = (request: Request) =>
  answer(async () => {
    const accountId = await requireAccountId(request);
    const balance = await creditBalance(accountId);
    return Response.json({ ...balance, elevenLabs: creditsPayElevenLabs(), songs: canPublishSongs(accountId) });
  });
