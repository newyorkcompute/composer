import { transcribeSpeech } from "@/lib/ai/dictation";
import { answer } from "@/lib/ai/refusal";

/** In seconds. Long enough to upload five minutes of speech and wait for the text. */
export const maxDuration = 300;

export const POST = (request: Request) => answer(() => transcribeSpeech(request));
