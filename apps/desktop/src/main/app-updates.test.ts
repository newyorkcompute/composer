import { EventEmitter } from "node:events";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { AppUpdates } from "./app-updates";

class FakeUpdater extends EventEmitter {
  setFeedURL = vi.fn();
  checkForUpdates = vi.fn();
}

let updater: FakeUpdater;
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
