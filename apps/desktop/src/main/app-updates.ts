import { z } from "zod";

import type { AppUpdateStatus } from "../shared/app-update";

const RELEASES_PAGE = "https://github.com/newyorkcompute/composer/releases/latest";
/** Electron Forge writes this file for each release. `latest` leaves out drafts and prereleases. */
const MANIFEST_URL = `${RELEASES_PAGE}/download/RELEASES.json`;
const CHECK_INTERVAL_MS = 4 * 60 * 60 * 1000;

const manifestSchema = z.object({ currentRelease: z.string().regex(/^\d+\.\d+\.\d+$/) });

/** Electron's `autoUpdater`. On a Mac it refuses an update that our own certificate did not sign. */
interface Updater {
  setFeedURL(options: { url: string; serverType: "json" }): void;
  checkForUpdates(): void;
  on(event: "update-downloaded" | "update-not-available", listener: () => void): unknown;
  on(event: "error", listener: (error: Error) => void): unknown;
}

interface AppUpdatesOptions {
  currentVersion: string;
  updater: Updater;
  /** Quits Composer, installs the update and opens it again. */
  restart: () => void;
  openInBrowser: (address: string) => Promise<void>;
  onChange: (status: AppUpdateStatus) => void;
}

/** Finds newer versions on GitHub and downloads them, so that a restart is all that is left. */
export class AppUpdates {
  private status: AppUpdateStatus = { kind: "none" };
  private checking: Promise<AppUpdateStatus> | null = null;

  constructor(private readonly options: AppUpdatesOptions) {}

  getStatus(): AppUpdateStatus {
    return this.status;
  }

  start(): void {
    const { updater } = this.options;
    updater.setFeedURL({ url: MANIFEST_URL, serverType: "json" });
    updater.on("update-downloaded", () => this.settle("ready"));
    updater.on("error", (error) => {
      console.error("Composer could not update itself:", error);
      this.settle("manual");
    });
    // The release was taken back between our look at it and the updater's.
    updater.on("update-not-available", () => this.setStatus({ kind: "none" }));

    const check = () =>
      void this.check().catch((error: unknown) => console.error("Checking for updates failed:", error));
    check();
    setInterval(check, CHECK_INTERVAL_MS);
  }

  /** Resolves once it is known whether there is a newer version, which then downloads. */
  check(): Promise<AppUpdateStatus> {
    this.checking ??= this.lookForNewer().finally(() => {
      this.checking = null;
    });
    return this.checking;
  }

  private async lookForNewer(): Promise<AppUpdateStatus> {
    if (this.status.kind === "downloading" || this.status.kind === "ready") return this.status;
    const response = await fetch(MANIFEST_URL, { cache: "no-store" });
    if (!response.ok) throw new Error(`GitHub answered ${response.status}.`);
    const { currentRelease } = manifestSchema.parse(await response.json());
    if (isNewer(currentRelease, this.options.currentVersion)) {
      this.setStatus({ kind: "downloading", version: currentRelease });
      this.options.updater.checkForUpdates();
    } else {
      this.setStatus({ kind: "none" });
    }
    return this.status;
  }

  async install(): Promise<void> {
    if (this.status.kind === "ready") this.options.restart();
    if (this.status.kind === "manual") await this.options.openInBrowser(RELEASES_PAGE);
  }

  /** An install can fail after the download was ready, too. */
  private settle(kind: "ready" | "manual"): void {
    if (this.status.kind !== "none") this.setStatus({ ...this.status, kind });
  }

  private setStatus(status: AppUpdateStatus): void {
    this.status = status;
    this.options.onChange(status);
  }
}

function isNewer(version: string, than: string): boolean {
  return version.localeCompare(than, "en", { numeric: true }) > 0;
}
