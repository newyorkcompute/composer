import { randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";

import type { ChatProviderId } from "@composer/assistant/chat-models";
import type { MusicProviderId } from "@composer/ai-music/music-provider";
import { describeError, errorTextSchema, type ErrorPlace } from "@composer/cloud/error-report";
import type { ErrorText } from "@composer/cloud/error-text";
import type { SongFormat } from "../shared/song-formats";

/** One thing that breaks over and over should not use up everyone's reports. */
const MOST_ERRORS = 20;

const storedSchema = z.object({
  enabled: z.boolean(),
  /** What this person has done at least once. */
  done: z.array(z.string()),
  lastOpened: z.string(),
});
type Stored = z.infer<typeof storedSchema>;

/**
 * Everything Composer counts. Only fixed words go in here, never a name, a path or anything that
 * someone wrote. The website's privacy page lists these, so change them together.
 */
export interface UsageCounts {
  /** At most once a day. */
  "app opened": Record<string, never>;
  "chat answered": { provider: ChatProviderId; model: string; worked: boolean };
  "music made": { provider: MusicProviderId; kind: string; worked: boolean };
  "song exported": { format: SongFormat | "midi" | "stems" };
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
 * who they are: the id is new each time Composer opens, and is never saved.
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
    await this.save();
  }

  readonly count: CountUsage = (name, details) => {
    if (!this.capture || !this.stored.enabled) return;
    // Says how many people get this far, without following any of them.
    const step = "kind" in details ? `${name}: ${details.kind}` : name;
    const isFirst = !("worked" in details && !details.worked) && !this.stored.done.includes(step);
    if (isFirst) {
      this.stored.done.push(step);
      this.save().catch(logFailure);
    }
    void this.send(name, { ...details, first_time: isFirst });
  };

  countOpening(today = new Date().toISOString().slice(0, 10)): void {
    if (!this.capture || !this.stored.enabled || this.stored.lastOpened === today) return;
    this.stored.lastOpened = today;
    this.save().catch(logFailure);
    this.count("app opened", {});
  }

  /** `part` is where it happened, such as "window". Resolves once it is sent, or could not be. */
  async reportError(error: unknown, part: string, place: ErrorPlace = "node", isHandled = false): Promise<void> {
    if (!this.capture || !this.stored.enabled) return;
    const report = describeError(toError(error), place, isHandled);
    const key = JSON.stringify(report);
    if (this.reported.has(key) || this.reported.size >= MOST_ERRORS) return;
    this.reported.add(key);
    await this.send("$exception", { ...report, part });
  }

  private async send(event: string, properties: Record<string, unknown>): Promise<void> {
    try {
      await this.capture?.(event, this.launchId, properties);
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

function logFailure(error: unknown): void {
  console.error("What to report could not be saved:", error);
}

function toError(error: unknown): Error | ErrorText {
  if (error instanceof Error) return error;
  const text = errorTextSchema.safeParse(error).data;
  // Anything can be thrown, also text that someone wrote.
  return text ?? { name: "Error", message: `Not an error, but a ${typeof error}`, stack: "" };
}
