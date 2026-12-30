import { EventEmitter } from "node:events";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { AppUpdates } from "./app-updates";

class FakeUpdater extends EventEmitter {
  setFeedURL = vi.fn();
  checkForUpdates = vi.fn();
}

let updater: FakeUpdater;
const restart = vi.fn();
const openInBrowser = vi.fn(async () => undefined);
const onChange = vi.fn();
const fetchMock = vi.fn<typeof fetch>();

const publish = (currentRelease: string) =>
  fetchMock.mockImplementation(async () => Response.json({ currentRelease, releases: [] }));

function startUpdates(currentVersion = "0.9.0"): AppUpdates {
  const updates = new AppUpdates({ currentVersion, updater, restart, openInBrowser, onChange });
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

it("offers the download page when it can't install the update, and tries again later", async () => {
  publish("0.10.0");
  const updates = startUpdates();
  await vi.waitFor(() => expect(updater.checkForUpdates).toHaveBeenCalledOnce());

  updater.emit("error", new Error("Cannot update while running on a read-only volume."));
  expect(onChange).toHaveBeenLastCalledWith({ kind: "manual", version: "0.10.0" });
  await updates.install();
  expect(openInBrowser).toHaveBeenCalledWith("https://github.com/newyorkcompute/composer/releases/latest");
  expect(restart).not.toHaveBeenCalled();

  await vi.advanceTimersByTimeAsync(4 * 60 * 60 * 1000);
  expect(updater.checkForUpdates).toHaveBeenCalledTimes(2);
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

it("offers the download page when installing fails after the download", async () => {
  publish("0.10.0");
  const updates = startUpdates();
  await updates.check();
  updater.emit("update-downloaded");
  updater.emit("error", new Error("The disk is full."));
  expect(updates.getStatus()).toEqual({ kind: "manual", version: "0.10.0" });
});
