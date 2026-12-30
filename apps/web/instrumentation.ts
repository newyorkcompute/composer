import type { Instrumentation } from "next";

import { describeError } from "@composer/cloud/error-report";
import { sendToPostHog } from "@/lib/posthog";

/** The visitor closed the page or the app before the answer was ready. */
const LEFT_EARLY = new Set(["AbortError", "ResponseAborted"]);

/** Next.js calls this for every error on the server that no code of ours caught. */
export const onRequestError: Instrumentation.onRequestError = async (error, request, { routePath, routeType }) => {
  if (!(error instanceof Error) || LEFT_EARLY.has(error.name)) return;
  // Nothing about the visitor, whose request it was. A new id each time, because PostHog needs one.
  await sendToPostHog("$exception", crypto.randomUUID(), {
    ...describeError(error, "node"),
    part: "website server",
    // The page's name in the code, such as /oauth/consent, and never the address that was opened.
    route: routePath,
    route_type: routeType,
    method: request.method,
  });
};
