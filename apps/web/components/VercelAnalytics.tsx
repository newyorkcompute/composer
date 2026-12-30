"use client";

import { Analytics } from "@vercel/analytics/next";

import { vercelVisit } from "@/lib/vercel-visit";

/** Vercel's own count of page views, beside ours in CountVisits. A layout on the server can't pass it a function. */
export function VercelAnalytics() {
  return <Analytics beforeSend={vercelVisit} />;
}
