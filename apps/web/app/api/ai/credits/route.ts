import { creditsPayElevenLabs } from "@/lib/ai/elevenlabs-song";
import { creditBalance, requireAccountId } from "@/lib/ai/metering";
import { answer } from "@/lib/ai/refusal";
import { profileOf } from "@/lib/songs/profiles";
import { canPublishSongs } from "@/lib/songs/settings";

/** What their songs say they are by, if they have a profile. Nobody should miss their balance because this failed. */
async function profileNameOf(accountId: string): Promise<string | undefined> {
  try {
    return (await profileOf(accountId))?.name;
  } catch (error) {
    console.error("The profile's name could not be read:", error);
  }
}

/** What the person who asks can still spend, whether ElevenLabs takes it, and whether and as whom they can publish songs. */
export const GET = (request: Request) =>
  answer(async () => {
    const accountId = await requireAccountId(request);
    const songs = canPublishSongs(accountId);
    const [balance, profileName] = await Promise.all([
      creditBalance(accountId),
      songs ? profileNameOf(accountId) : undefined,
    ]);
    return Response.json({ ...balance, elevenLabs: creditsPayElevenLabs(), songs, profileName });
  });
