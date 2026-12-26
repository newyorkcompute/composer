import { answerChat } from "@/lib/ai/chat";
import { answer } from "@/lib/ai/refusal";

/** In seconds. The longest that every Vercel plan allows. */
export const maxDuration = 300;

export const POST = (request: Request) => answer(() => answerChat(request));
