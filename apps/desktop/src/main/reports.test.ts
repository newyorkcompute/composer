import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { countMusic } from "./music-providers/count-music";
import { Reports } from "./reports";

const capture = vi.fn(async (_event: string, _id: string, _properties: Record<string, unknown>) => {});
let userDataDirectory: string;

async function open(options: { capture: typeof capture | null } = { capture }) {
  const reports = new Reports({ userDataDirectory, ...options });
  await reports.restore();
  return reports;
}
const stored = () => readFile(path.join(userDataDirectory, "reports.json"), "utf8");
const events = () => capture.mock.calls.map(([event, , { first_time }]) => [event, first_time]);

beforeEach(async () => {
  capture.mockReset().mockResolvedValue();
  userDataDirectory = await mkdtemp(path.join(os.tmpdir(), "composer-reports-"));
});

describe("usage counts", () => {
  it("marks what someone does for the first time, also after a restart", async () => {
    const reports = await open();
    reports.count("song exported", { format: "wav" });
    reports.count("song exported", { format: "mp3" });
    await vi.waitFor(async () => expect(await stored()).toContain("song exported"));
    (await open()).count("song exported", { format: "wav" });
    expect(events()).toEqual([["song exported", true], ["song exported", false], ["song exported", false]]);
  });

  it("doesn't take a failure for the first time", async () => {
    const reports = await open();
    reports.count("music made", { provider: "lyria", kind: "song", worked: false });
    reports.count("music made", { provider: "lyria", kind: "song", worked: true });
    expect(events()).toEqual([["music made", false], ["music made", true]]);
  });

  it("marks the first song also for someone who made something else before", async () => {
    const reports = await open();
    reports.count("music made", { provider: "elevenlabs", kind: "stems", worked: true });
    reports.count("music made", { provider: "lyria", kind: "song", worked: true });
    expect(events()).toEqual([["music made", true], ["music made", true]]);
  });

  it("counts opening once a day", async () => {
    (await open()).countOpening("2027-01-01");
    await vi.waitFor(async () => expect(await stored()).toContain("app opened"));
    (await open()).countOpening("2027-01-01");
    (await open()).countOpening("2027-01-02");
    expect(events()).toEqual([["app opened", true], ["app opened", false]]);
  });

  it("uses a new id each time Composer opens, and saves none", async () => {
    (await open()).count("song exported", { format: "wav" });
    (await open()).count("song exported", { format: "wav" });
    const [first, second] = capture.mock.calls.map(([, id]) => id);
    expect(first).not.toBe(second);
    await vi.waitFor(async () => expect(await stored()).not.toMatch(new RegExp(`${first}|${second}`)));
  });
});

describe("the off switch", () => {
  it("stops everything at once, and stays off", async () => {
    const reports = await open();
    await reports.setEnabled(false);
    for (const each of [reports, await open()]) {
      expect(each.isEnabled()).toBe(false);
      each.countOpening();
      each.count("song exported", { format: "wav" });
      await each.reportError(new Error("Broken"), "window");
    }
    expect(capture).not.toHaveBeenCalled();
  });

  it("counts as off when its file is damaged", async () => {
    await writeFile(path.join(userDataDirectory, "reports.json"), "{");
    expect((await open()).isEnabled()).toBe(false);
  });
});

describe("error reports", () => {
  it("sends the same error once, and only so many", async () => {
    const reports = await open();
    const same = new Error("Broken");
    await reports.reportError(same, "window");
    await reports.reportError(same, "window");
    expect(capture).toHaveBeenCalledOnce();
    for (let number = 0; number < 50; number += 1) await reports.reportError(new Error(`Broken ${number}`), "window");
    expect(capture).toHaveBeenCalledTimes(20);
  });

  it("never sends text that was thrown", async () => {
    const reports = await open();
    await reports.reportError("Dear Ana", "main process");
    await reports.reportError({ stack: "Dear Ana" }, "main process");
    expect(JSON.stringify(capture.mock.calls)).not.toContain("Ana");
  });

  it("carries on while offline, and sends nothing from other builds", async () => {
    capture.mockRejectedValue(new Error("offline"));
    await (await open()).reportError(new Error("Broken"), "window");
    capture.mockClear();
    await (await open({ capture: null })).reportError(new Error("Broken"), "window");
    expect(capture).not.toHaveBeenCalled();
  });
});

describe("music counts", () => {
  const session = () => ({ signal: new AbortController().signal });

  it("counts songs that were made or failed, but not ones that were stopped", async () => {
    const count = vi.fn();
    class Provider {
      readonly id = "lyria";
      #answers = [async () => "song", async () => Promise.reject(new Error("no")), async () => Promise.reject(new Error("stopped"))];
      generate() {
        return this.#answers.shift()!();
      }
    }
    const provider = countMusic(new Provider() as never, count);
    await expect(provider.generate({} as never, session())).resolves.toBe("song");
    await expect(provider.generate({} as never, session())).rejects.toThrow("no");
    await expect(provider.generate({} as never, { signal: AbortSignal.abort() })).rejects.toThrow("stopped");
    expect(count.mock.calls.map(([, details]) => details)).toEqual([
      { provider: "lyria", kind: "song", worked: true },
      { provider: "lyria", kind: "song", worked: false },
    ]);
  });
});
