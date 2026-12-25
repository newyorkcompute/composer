import type { ReportSpend } from "@composer/desktop/shared/session-cost";

/**
 * A `fetch` for one kind of paid music request. It reports each one that the service
 * accepts, so a job that takes several, or fails halfway, still counts in full.
 */
export function fetchReportingSpend(
  usd: number | null,
  onSpend: ReportSpend | undefined,
): typeof fetch {
  return async (...args) => {
    const response = await fetch(...args);
    if (response.ok) onSpend?.({ kind: "music", usd });
    return response;
  };
}
