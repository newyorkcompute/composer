import { initBotId } from "botid/client/core";

// Joining the waitlist and starting to sign in are server actions on these pages. lib/bot-check.ts
// checks what this sends along.
if (process.env.ON_VERCEL) {
  initBotId({
    protect: [
      { path: "/", method: "POST" },
      { path: "/sign-in", method: "POST" },
    ],
  });
}
