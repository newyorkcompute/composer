import { initBotId } from "botid/client/core";

// Starting to sign in is a server action on this page. lib/bot-check.ts checks what this sends along.
if (process.env.ON_VERCEL) initBotId({ protect: [{ path: "/sign-in", method: "POST" }] });
