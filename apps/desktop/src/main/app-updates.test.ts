import { EventEmitter } from "node:events";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { AppUpdates } from "./app-updates";

class FakeUpdater extends EventEmitter {
  setFeedURL = vi.fn();
  checkForUpdates = vi.fn();
}

let updater: FakeUpdater;
let powerMonitor: EventEmitter;
const restart = vi.fn();
const moveToApplications = vi.fn();
const onFailure = vi.fn();
const openInBrowser = vi.fn(async () => undefined);
const onChange = vi.fn();
const fetchMock = vi.fn<typeof fetch>();

const publish = (currentRelease: string) =>
  fetchMock.mockImplementation(async () => Response.json({ currentRelease, releases: [] }));

function startUpdates(currentVersion = "0.9.0"): AppUpdates {
  const updates = new AppUpdates({
    currentVersion,
    updater,
    powerMonitor,
    restart,
    moveToApplications,
    openInBrowser,
    onChange,
    onFailure,
  });
  updates.start();
  return updates;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  vi.stubGlobal("fetch", fetchMock);
  updater = new FakeUpdater();
  powerMonitor = new EventEmitter();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("downloads a newer version, then restarts into it", async () => {
  publish("0.10.0");
  const updates = startUpdates();
  await vi.waitFor(() => expect(updater.checkForUpdates).toHaveBeenCalledOnce());
  expect(updates.getStatus()).toEqual({ kind: "downloading", version: "0.10.0" });

  updater.emit("update-downloaded");
  expect(onChange).toHaveBeenLastCalledWith({ kind: "ready", version: "0.10.0" });
  await updates.install();
  expect(onChange).toHaveBeenLastCalledWith({ kind: "restarting", version: "0.10.0" });
  await vi.advanceTimersByTimeAsync(1000);
  expect(restart).toHaveBeenCalledOnce();
  expect(openInBrowser).not.toHaveBeenCalled();
});

it.each(["0.9.0", "0.8.12"])("leaves version 0.9.0 alone when %s is the latest", async (latest) => {
  publish(latest);
  const updates = startUpdates();
  expect(await updates.check()).toEqual({ kind: "none" });
  expect(updater.checkForUpdates).not.toHaveBeenCalled();
});

it("offers to move when macOS runs it from a place it can't change", async () => {
  publish("0.10.0");
  const updates = startUpdates();
  await vi.waitFor(() => expect(updater.checkForUpdates).toHaveBeenCalledOnce());

  const error = new Error("Cannot update while running on a read-only volume.");
  updater.emit("error", Object.assign(error, { code: 8, domain: "SQRLUpdaterErrorDomain" }));
  expect(onChange).toHaveBeenLastCalledWith({ kind: "misplaced", version: "0.10.0" });
  expect(await updates.check()).toEqual({ kind: "misplaced", version: "0.10.0" });
  await updates.install();
  expect(moveToApplications).toHaveBeenCalledOnce();
  expect(openInBrowser).not.toHaveBeenCalled();
});

it("tries a broken download again by itself, without a button", async () => {
  publish("0.10.0");
  const updates = startUpdates();
  await vi.waitFor(() => expect(updater.checkForUpdates).toHaveBeenCalledOnce());

  updater.emit("error", new Error("The network connection was lost."));
  expect(updates.getStatus().kind).toBe("downloading");
  await vi.advanceTimersByTimeAsync(60 * 1000);
  expect(updater.checkForUpdates).toHaveBeenCalledTimes(2);
  updater.emit("update-downloaded");
  expect(updates.getStatus()).toEqual({ kind: "ready", version: "0.10.0" });
  expect(onFailure).not.toHaveBeenCalled();
});

it("offers the new version's file when the update keeps failing, and still tries again later", async () => {
  publish("0.10.0");
  const updates = startUpdates();
  await vi.waitFor(() => expect(updater.checkForUpdates).toHaveBeenCalledOnce());

  const error = new Error("The signature did not pass validation.");
  updater.emit("error", error);
  await vi.advanceTimersByTimeAsync(60 * 1000);
  updater.emit("error", error);
  await vi.advanceTimersByTimeAsync(10 * 60 * 1000);
  expect(updater.checkForUpdates).toHaveBeenCalledTimes(3);
  updater.emit("error", error);
  expect(updates.getStatus()).toEqual({ kind: "manual", version: "0.10.0" });
  expect(onFailure).toHaveBeenCalledExactlyOnceWith(error);
  await updates.install();
  expect(openInBrowser).toHaveBeenCalledWith(
    "https://github.com/newyorkcompute/composer/releases/download/v0.10.0/Composer-0.10.0-arm64.dmg",
  );

  await vi.advanceTimersByTimeAsync(4 * 60 * 60 * 1000);
  expect(updater.checkForUpdates).toHaveBeenCalledTimes(4);
  updater.emit("error", error);
  expect(updates.getStatus().kind).toBe("manual");
});

it("says so when GitHub can't be reached or has no release", async () => {
  fetchMock.mockImplementation(async () => new Response("Not Found", { status: 404 }));
  const updates = startUpdates();
  await expect(updates.check()).rejects.toThrow("404");
  expect(updates.getStatus()).toEqual({ kind: "none" });
});

it("shares one look at GitHub between the menu and the timer", async () => {
  publish("0.10.0");
  const updates = startUpdates();
  await Promise.all([updates.check(), updates.check()]);
  expect(fetchMock).toHaveBeenCalledOnce();
  expect(updater.checkForUpdates).toHaveBeenCalledOnce();
});

it("offers the new version's file when installing fails after the download", async () => {
  publish("0.10.0");
  const updates = startUpdates();
  await updates.check();
  updater.emit("update-downloaded");
  updater.emit("error", new Error("The disk is full."));
  expect(updates.getStatus()).toEqual({ kind: "manual", version: "0.10.0" });
});

/** Starts Composer with 0.10.0 downloaded, and 0.11.0 published since. */
async function startWithNewerThanReady(): Promise<AppUpdates> {
  publish("0.10.0");
  const updates = startUpdates();
  await updates.check();
  updater.emit("update-downloaded");
  publish("0.11.0");
  await updates.check();
  expect(updater.checkForUpdates).toHaveBeenCalledTimes(2);
  return updates;
}

it("goes straight to the newest version, and keeps the one that is ready until then", async () => {
  const updates = await startWithNewerThanReady();
  expect(updates.getStatus()).toEqual({ kind: "ready", version: "0.10.0" });
  // Still downloading, so this must not start it again.
  await updates.check();
  updater.emit("update-downloaded");
  expect(updates.getStatus()).toEqual({ kind: "ready", version: "0.11.0" });
  // Electron would forget the version it has if it was asked for the same one again.
  await updates.check();
  expect(updater.checkForUpdates).toHaveBeenCalledTimes(2);
});

it("keeps the version that is ready when a newer one doesn't download", async () => {
  const updates = await startWithNewerThanReady();
  updater.emit("error", new Error("The network connection was lost."));
  expect(updates.getStatus()).toEqual({ kind: "ready", version: "0.10.0" });
  expect(onFailure).not.toHaveBeenCalled();
  // Another check would make Electron delete the version that is ready.
  await vi.advanceTimersByTimeAsync(8 * 60 * 60 * 1000);
  expect(updater.checkForUpdates).toHaveBeenCalledTimes(2);
  await updates.install();
  await vi.advanceTimersByTimeAsync(1000);
  expect(restart).toHaveBeenCalledOnce();
});

it("looks for updates soon after the Mac wakes", async () => {
  publish("0.9.0");
  await startUpdates().check();
  publish("0.10.0");
  powerMonitor.emit("resume");
  await vi.advanceTimersByTimeAsync(60 * 1000);
  expect(updater.checkForUpdates).toHaveBeenCalledOnce();
});

it("offers the update again when the person cancels the restart", async () => {
  publish("0.10.0");
  const updates = startUpdates();
  await updates.check();
  updater.emit("update-downloaded");
  await updates.install();
  updates.cancelRestart();
  expect(updates.getStatus()).toEqual({ kind: "ready", version: "0.10.0" });
  await vi.advanceTimersByTimeAsync(1000);
  expect(restart).not.toHaveBeenCalled();
});

it("still offers the version that is ready when GitHub can't be reached", async () => {
  publish("0.10.0");
  const updates = startUpdates();
  await updates.check();
  updater.emit("update-downloaded");
  fetchMock.mockRejectedValue(new TypeError("fetch failed"));
  expect(await updates.check()).toEqual({ kind: "ready", version: "0.10.0" });
});

it("keeps looking for updates after a newer release was taken back", async () => {
  const updates = await startWithNewerThanReady();
  updater.emit("update-not-available");
  expect(updates.getStatus()).toEqual({ kind: "none" });
  publish("0.12.0");
  await updates.check();
  expect(updates.getStatus()).toEqual({ kind: "downloading", version: "0.12.0" });
  expect(updater.checkForUpdates).toHaveBeenCalledTimes(3);
});

it("offers the update again when a newer one fails to download during a cancelled restart", async () => {
  const updates = await startWithNewerThanReady();
  await updates.install();
  updater.emit("error", new Error("The network connection was lost."));
  expect(updates.getStatus().kind).toBe("restarting");
  updates.cancelRestart();
  expect(updates.getStatus()).toEqual({ kind: "ready", version: "0.10.0" });

  // Nothing downloads anymore, so this one comes from the install.
  await updates.install();
  updater.emit("error", new Error("The disk is full."));
  expect(updates.getStatus()).toEqual({ kind: "manual", version: "0.10.0" });
  await updates.check();
  expect(updater.checkForUpdates).toHaveBeenCalledTimes(3);
});

it("doesn't restart when the update is gone by then", async () => {
  const updates = await startWithNewerThanReady();
  await updates.install();
  updater.emit("update-not-available");
  await vi.advanceTimersByTimeAsync(1000);
  expect(restart).not.toHaveBeenCalled();
});
