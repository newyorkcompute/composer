import { creditsPayElevenLabs } from "@/lib/ai/elevenlabs-song";
import { creditBalance, requireAccountId } from "@/lib/ai/metering";
import { answer } from "@/lib/ai/refusal";

/** What the person who asks can still spend, and whether ElevenLabs takes it. */
export const GET = (request: Request) =>
  answer(async () => {
    const balance = await creditBalance(await requireAccountId(request));
    return Response.json({ ...balance, elevenLabs: creditsPayElevenLabs() });
  });
