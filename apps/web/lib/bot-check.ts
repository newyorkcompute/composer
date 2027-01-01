import "server-only";
import { checkBotId } from "botid/server";

/** Only works on Vercel, and only for the pages listed in instrumentation-client.ts. */
export async function isBot(): Promise<boolean> {
  return Boolean(process.env.ON_VERCEL) && (await checkBotId()).isBot;
}

export const NOT_A_PERSON = "We couldn’t tell that you’re a person. Reload the page and try again.";
