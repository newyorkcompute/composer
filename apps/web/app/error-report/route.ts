import { after } from "next/server";
import { z } from "zod";

import { describeError, errorTextSchema, isOurError } from "@composer/cloud/error-report";
import { countableVisitor } from "@/lib/analytics";
import { limitedJson } from "@/lib/limited-body";
import { sendToPostHog } from "@/lib/posthog";

const reportSchema = errorTextSchema.extend({ path: z.string().max(4000) });

/** Reports an error in the browser, which instrumentation-client.ts sends. */
export async function POST(request: Request) {
  // Other sites can't add to our errors.
  if (request.headers.get("sec-fetch-site") !== "same-origin") return new Response(null, { status: 403 });
  const report = reportSchema.safeParse(await limitedJson(request, 500_000)).data;
  if (!report) return new Response(null, { status: 400 });

  const visitor = await countableVisitor();
  const error = describeError(report, "browser");
  if (visitor && isOurError(error)) {
    const properties = { ...error, ...visitor.kind, part: "website", $pathname: report.path };
    after(() => sendToPostHog("$exception", crypto.randomUUID(), properties));
  }
  return new Response(null, { status: 204 });
}
