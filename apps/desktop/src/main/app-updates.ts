import { z } from "zod";

import type { AppUpdateStatus } from "../shared/app-update";

export const RELEASES = "https://github.com/newyorkcompute/composer/releases";
/** Electron Forge writes this file for each release. `latest` leaves out drafts and prereleases. */
const MANIFEST_URL = `${RELEASES}/latest/download/RELEASES.json`;
const CHECK_INTERVAL_MS = 4 * 60 * 60 * 1000;
/** A download of this size can break off. Trying again costs the person nothing. */
const RETRY_DELAYS_MS = [60 * 1000, 10 * 60 * 1000];
/** A Mac takes a moment to get back online after it wakes. */
const WAKE_DELAY_MS = 30 * 1000;
/** Long enough to read that Composer restarts. Its windows are gone for some seconds after that. */
const RESTART_NOTICE_MS = 800;

const manifestSchema = z.object({ currentRelease: z.string().regex(/^\d+\.\d+\.\d+$/) });

/** Electron hands on the code and the domain of the updater's own errors. */
type UpdaterError = Error & { code?: number; domain?: string };

/**
 * macOS runs a downloaded app from a read-only copy until someone moves it in Finder. The updater
 * sees that before it downloads anything.
 */
const isReadOnly = ({ code, domain }: UpdaterError) => domain === "SQRLUpdaterErrorDomain" && code === 8;

/** Electron's `autoUpdater`. On a Mac it refuses an update that our own certificate did not sign. */
interface Updater {
  setFeedURL(options: { url: string; serverType: "json" }): void;
  checkForUpdates(): void;
  on(event: "update-downloaded" | "update-not-available", listener: () => void): unknown;
  on(event: "error", listener: (error: UpdaterError) => void): unknown;
}

/** Electron's `powerMonitor`. */
interface PowerMonitor {
  on(event: "resume", listener: () => void): unknown;
}

interface AppUpdatesOptions {
  currentVersion: string;
  updater: Updater;
  powerMonitor: PowerMonitor;
  /** Quits Composer, installs the update and opens it again. */
  restart: () => void;
  /** Quits Composer, moves it to the Applications folder and opens it there. */
  moveToApplications: () => void;
  openInBrowser: (address: string) => Promise<void>;
  onChange: (status: AppUpdateStatus) => void;
  /** Tells us why an update failed. Only the person's own Mac would know otherwise. */
  onFailure: (error: Error) => void;
}

/** Finds newer versions on GitHub and downloads them, so that a restart is all that is left. */
export class AppUpdates {
  private status: AppUpdateStatus = { kind: "none" };
  private checking: Promise<AppUpdateStatus> | null = null;
  private retryDelays: number[] = [];
  private restartTimer: NodeJS.Timeout | undefined;
  /**
   * A still newer version, asked for while another one was ready. It stays set if its download
   * fails: one more check would make Electron delete the version that is ready.
   */
  private replacement: { version: string; isDownloading: boolean } | null = null;

  constructor(private readonly options: AppUpdatesOptions) {}

  getStatus(): AppUpdateStatus {
    return this.status;
  }

  start(): void {
    const { updater, powerMonitor } = this.options;
    updater.setFeedURL({ url: MANIFEST_URL, serverType: "json" });
    updater.on("update-downloaded", () => this.handleDownloaded());
    updater.on("error", (error) => this.handleError(error));
    // The release was taken back between our look at it and the updater's.
    updater.on("update-not-available", () => {
      this.replacement = null;
      this.setStatus({ kind: "none" });
    });

    const check = () =>
      void this.check().catch((error: unknown) => console.error("Checking for updates failed:", error));
    check();
    setInterval(check, CHECK_INTERVAL_MS);
    // The interval may not count the hours that a Mac sleeps.
    powerMonitor.on("resume", () => setTimeout(check, WAKE_DELAY_MS));
  }

  /** Resolves once it is known whether there is a newer version, which then downloads. */
  check(): Promise<AppUpdateStatus> {
    this.checking ??= this.lookForNewer().finally(() => {
      this.checking = null;
    });
    return this.checking;
  }

  private async lookForNewer(): Promise<AppUpdateStatus> {
    // After one that failed for good, each later check tries once more.
    const { kind } = this.status;
    if (kind === "downloading" || kind === "restarting" || kind === "misplaced") return this.status;
    if (this.replacement) return this.status;
    let currentRelease: string;
    try {
      currentRelease = await fetchLatestVersion();
    } catch (error) {
      // A restart needs no connection, so the menu can still offer the one that is ready.
      if (this.status.kind !== "ready" && this.status.kind !== "restarting") throw error;
      console.error("Looking for a still newer version failed:", error);
      return this.status;
    }
    // The person may have pressed Update in the meantime.
    if (this.status.kind === "restarting") return this.status;
    if (this.status.kind === "ready") {
      // The one that is ready can be installed all the while. Asking for the same one again would
      // make Electron forget that it has it.
      if (isNewer(currentRelease, this.status.version)) {
        this.replacement = { version: currentRelease, isDownloading: true };
        this.options.updater.checkForUpdates();
      }
      return this.status;
    }
    if (isNewer(currentRelease, this.options.currentVersion)) {
      this.retryDelays = kind === "none" ? [...RETRY_DELAYS_MS] : [];
      this.setStatus({ kind: "downloading", version: currentRelease });
      this.options.updater.checkForUpdates();
    } else {
      this.setStatus({ kind: "none" });
    }
    return this.status;
  }

  async install(): Promise<void> {
    const { status, options } = this;
    if (status.kind === "ready") {
      this.setStatus({ ...status, kind: "restarting" });
      this.restartTimer = setTimeout(options.restart, RESTART_NOTICE_MS);
    }
    if (status.kind === "misplaced") options.moveToApplications();
    if (status.kind === "manual") {
      const { version } = status;
      // Electron Forge names the file. The website's download is the same one.
      await options.openInBrowser(`${RELEASES}/download/v${version}/Composer-${version}-arm64.dmg`);
    }
  }

  /** The person chose to keep Composer open, such as to save a song first. */
  cancelRestart(): void {
    if (this.status.kind === "restarting") this.settle("ready");
  }

  private handleDownloaded(): void {
    if (this.status.kind === "none") return;
    const { kind, version } = this.status;
    this.setStatus({
      kind: kind === "restarting" ? kind : "ready",
      version: this.replacement?.version ?? version,
    });
    this.replacement = null;
  }

  private handleError(error: UpdaterError): void {
    console.error("Composer could not update itself:", error);
    if (this.replacement?.isDownloading) {
      // The version that is ready is still there, also while Composer prepares to restart into it.
      this.replacement.isDownloading = false;
      return;
    }
    if (isReadOnly(error)) return this.settle("misplaced");
    const delay = this.status.kind === "downloading" ? this.retryDelays.shift() : undefined;
    if (delay !== undefined) {
      setTimeout(() => this.options.updater.checkForUpdates(), delay);
      return;
    }
    this.options.onFailure(error);
    this.replacement = null;
    this.settle("manual");
  }

  /** An install can fail after the download was ready, too. */
  private settle(kind: "ready" | "misplaced" | "manual"): void {
    if (this.status.kind !== "none") this.setStatus({ ...this.status, kind });
  }

  private setStatus(status: AppUpdateStatus): void {
    // Cancelled, or there is nothing left to restart into.
    if (status.kind !== "restarting") clearTimeout(this.restartTimer);
    this.status = status;
    this.options.onChange(status);
  }
}

async function fetchLatestVersion(): Promise<string> {
  const response = await fetch(MANIFEST_URL, { cache: "no-store" });
  if (!response.ok) throw new Error(`GitHub answered ${response.status}.`);
  return manifestSchema.parse(await response.json()).currentRelease;
}

function isNewer(version: string, than: string): boolean {
  return version.localeCompare(than, "en", { numeric: true }) > 0;
}
