/** Sends one event, if the site has PostHog's settings. It never fails, because no page should wait for it or break. */
export async function sendToPostHog(
  event: string,
  distinctId: string,
  properties: Record<string, unknown>,
  timestamp = new Date(),
): Promise<void> {
  const token = process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN;
  // A build tries every page out, and what fails then is not a visitor's problem.
  if (!token || process.env.NEXT_PHASE === "phase-production-build") return;
  try {
    const host = process.env.NEXT_PUBLIC_POSTHOG_HOST || "https://us.i.posthog.com";
    const response = await fetch(new URL("/i/v0/e/", host), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        api_key: token,
        event,
        distinct_id: distinctId,
        timestamp: timestamp.toISOString(),
        properties: { ...properties, $process_person_profile: false },
      }),
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) console.error("PostHog refused an event", response.status);
  } catch (error) {
    console.error("PostHog can't be reached", error);
  }
}
