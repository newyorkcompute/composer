import { makeMusic, musicAgain, stopMusic } from "@/lib/ai/music";
import { answer } from "@/lib/ai/refusal";

/** In seconds. A new part takes up to three songs in a row. Vercel allows this from its Pro plan on. */
export const maxDuration = 800;

export const POST = (request: Request) => answer(() => makeMusic(request));

/** The reply again, for an app that lost its connection. */
export const GET = (request: Request) => answer(() => musicAgain(request));

export const DELETE = (request: Request) => answer(() => stopMusic(request));
