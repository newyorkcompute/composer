import { randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";

import type { ChatProviderId } from "@composer/assistant/chat-models";
import type { MusicProviderId } from "@composer/ai-music/music-provider";
import { describeError, errorTextSchema, type ErrorPlace } from "@composer/cloud/error-report";
import type { ErrorText } from "@composer/cloud/error-text";
import type { Feature } from "../shared/features";
import type { SongFormat } from "../shared/song-formats";

/** One thing that breaks over and over should not use up everyone's reports. */
const MOST_ERRORS = 20;

const storedSchema = z.object({
  enabled: z.boolean(),
  /** What this person has done at least once. */
  done: z.array(z.string()),
  lastOpened: z.string(),
  /** Tells us that the same computer came back. Missing until something is counted, and once this is off. */
  id: z.uuid().optional(),
});
type Stored = z.infer<typeof storedSchema>;

/**
 * Everything Composer counts. Only fixed words go in here, never a name, a path or anything that
 * someone wrote. The website's privacy page lists these, so change them together.
 */
export interface UsageCounts {
  /** At most once a day, also when Composer stays open for many. */
  "app opened": Record<string, never>;
  "chat answered": { provider: ChatProviderId; model: string; worked: boolean };
  "music made": { provider: MusicProviderId; kind: string; worked: boolean };
  "song exported": { format: SongFormat | "midi" | "stems" };
  "feature used": { feature: Feature };
  /** The browser opened to sign in. */
  "app sign-in started": Record<string, never>;
  "app sign-in finished": Record<string, never>;
  /** Our server refused a request, because too few credits are left for it. */
  "credits ran out": Record<string, never>;
}

export type CountUsage = <Name extends keyof UsageCounts>(name: Name, details: UsageCounts[Name]) => void;

type Capture = (event: string, distinctId: string, properties: Record<string, unknown>) => Promise<void>;

interface ReportsOptions {
  userDataDirectory: string;
  /** Null in builds that are not for everyone, so that tests and development don't count. */
  capture: Capture | null;
}

/**
 * Tells us what breaks and what gets used, unless the person turned that off. Nothing in it says
 * who they are. Counts carry a random id that stays on this computer, to see if people come back.
 * It must never go with an account, an email address or feedback, or it would say whose it is.
 * Error reports don't need it, so theirs is new each time Composer opens.
 */
export class Reports {
  private readonly file: string;
  private readonly capture: Capture | null;
  private readonly launchId = randomUUID();
  private readonly reported = new Set<string>();
  private stored: Stored = { enabled: true, done: [], lastOpened: "" };
  private saving: Promise<void> = Promise.resolve();

  constructor({ userDataDirectory, capture }: ReportsOptions) {
    this.file = path.join(userDataDirectory, "reports.json");
    this.capture = capture;
  }

  /** Call before anything is reported, or someone who turned this off is not heard. */
  async restore(): Promise<void> {
    let text: string;
    try {
      text = await readFile(this.file, "utf8");
    } catch (error) {
      // Someone new. Any other file that can't be read may say "off".
      this.stored.enabled = (error as NodeJS.ErrnoException).code === "ENOENT";
      return;
    }
    try {
      this.stored = storedSchema.parse(JSON.parse(text));
    } catch {
      this.stored.enabled = false;
    }
  }

  isEnabled(): boolean {
    return this.stored.enabled;
  }

  async setEnabled(enabled: boolean): Promise<void> {
    this.stored.enabled = enabled;
    if (!enabled) delete this.stored.id;
    await this.save();
  }

  readonly count: CountUsage = (name, details) => {
    if (!this.capture || !this.stored.enabled) return;
    const step = stepOf(name, details);
    const isFirst = !("worked" in details && !details.worked) && !this.stored.done.includes(step);
    if (isFirst) this.stored.done.push(step);
    const isNew = this.stored.id === undefined;
    const id = (this.stored.id ??= randomUUID());
    if (isFirst || isNew) this.save().catch(logFailure);
    void this.send(name, id, { ...details, first_time: isFirst });
  };

  countOpening(today = new Date().toISOString().slice(0, 10)): void {
    if (!this.capture || !this.stored.enabled || this.stored.lastOpened === today) return;
    this.stored.lastOpened = today;
    this.count("app opened", {});
    this.save().catch(logFailure);
  }

  /** `part` is where it happened, such as "window". Resolves once it is sent, or could not be. */
  async reportError(error: unknown, part: string, place: ErrorPlace = "node", isHandled = false): Promise<void> {
    if (!this.capture || !this.stored.enabled) return;
    const report = describeError(toError(error), place, isHandled);
    const key = JSON.stringify(report);
    if (this.reported.has(key) || this.reported.size >= MOST_ERRORS) return;
    this.reported.add(key);
    await this.send("$exception", this.launchId, { ...report, part });
  }

  private async send(event: string, id: string, properties: Record<string, unknown>): Promise<void> {
    try {
      await this.capture?.(event, id, properties);
    } catch {
      // Offline. A count or a report is not worth a retry.
    }
  }

  private save(): Promise<void> {
    const text = JSON.stringify({ version: 1, ...this.stored });
    this.saving = this.saving
      .catch(() => undefined)
      .then(async () => {
        await mkdir(path.dirname(this.file), { recursive: true });
        await writeFile(this.file, text, "utf8");
      });
    return this.saving;
  }
}

/** What someone does for the first time only once. */
function stepOf(name: string, details: UsageCounts[keyof UsageCounts]): string {
  if ("kind" in details) return `${name}: ${details.kind}`;
  if ("feature" in details) return `${name}: ${details.feature}`;
  return name;
}

function logFailure(error: unknown): void {
  console.error("What to report could not be saved:", error);
}

function toError(error: unknown): Error | ErrorText {
  if (error instanceof Error) return error;
  const text = errorTextSchema.safeParse(error).data;
  // Anything can be thrown, also text that someone wrote.
  return text ?? { name: "Error", message: `Not an error, but a ${typeof error}`, stack: "" };
}
