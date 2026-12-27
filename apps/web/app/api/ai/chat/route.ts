import { answerChat } from "@/lib/ai/chat";
import { answer } from "@/lib/ai/refusal";

/** In seconds. A long answer takes minutes, and one that is cut off here is never paid for. */
export const maxDuration = 800;

export const POST = (request: Request) => answer(() => answerChat(request));
