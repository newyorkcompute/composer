const REQUEST_TIMEOUT_MS = 15_000;
const POSTHOG_URL = "https://us.i.posthog.com";
/** Not a secret: it can only add events to Composer's PostHog project, not read them. */
const PROJECT_TOKEN = "phc_xdwzNNLYVRDoS3oRd8aYyFYq3gTyWubpCtpuq68jkug7";

/** Sends events to PostHog, without a profile of the person or the address they come from. */
export class PostHog {
  private readonly appVersion: string;
  private readonly system: { name: string; version: string };
  private readonly serverUrl: string;

  constructor(options: {
    appVersion: string;
    system: { name: string; version: string };
    /** A stand-in for PostHog, to try this without sending anything. */
    serverUrl?: string;
  }) {
    this.appVersion = options.appVersion;
    this.system = options.system;
    this.serverUrl = options.serverUrl ?? POSTHOG_URL;
  }

  /** Rejects if PostHog can't be reached or refuses the event. */
  async capture(event: string, distinctId: string, properties: Record<string, unknown>): Promise<void> {
    const response = await fetch(new URL("/i/v0/e/", this.serverUrl), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        api_key: PROJECT_TOKEN,
        event,
        distinct_id: distinctId,
        timestamp: new Date().toISOString(),
        properties: {
          ...properties,
          $app_version: this.appVersion,
          $os: this.system.name,
          $os_version: this.system.version,
          $process_person_profile: false,
          // PostHog adds the address this came from, unless there is one already. Null counts as none.
          $ip: "0.0.0.0",
          $geoip_disable: true,
        },
      }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(`PostHog answered ${response.status}.`);
  }
}
