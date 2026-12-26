import { creditBalance, requireAccountId } from "@/lib/ai/metering";
import { answer } from "@/lib/ai/refusal";

/** What the person who asks can still spend. */
export const GET = (request: Request) =>
  answer(async () => Response.json(await creditBalance(await requireAccountId(request))));
