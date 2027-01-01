import { initBotId } from "botid/client/core";

import { errorText } from "@composer/cloud/error-text";

// Joining an email list, starting to sign in, commenting and reporting are server actions on these pages. lib/bot-check.ts
// checks what this sends along.
if (process.env.ON_VERCEL) {
  initBotId({
    protect: [
      // All of them, because someone's page can have any name. This fits every path, with more than one part too.
      { path: "/*", method: "POST" },
    ],
  });
}

/** One broken page can fail many times a second. */
const MOST_REPORTS = 5;
let reports = 0;

/** Our server cleans it and passes it on. It keeps nothing in the browser. */
function report(error: unknown) {
  // One with a digest failed on the server, which reported it with the details.
  if (!(error instanceof Error) || "digest" in error || reports >= MOST_REPORTS) return;
  reports += 1;
  navigator.sendBeacon("/error-report", JSON.stringify({ ...errorText(error), path: location.pathname }));
}

if (process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN) {
  addEventListener("error", (event) => report(event.error));
  addEventListener("unhandledrejection", (event) => report(event.reason));
}
