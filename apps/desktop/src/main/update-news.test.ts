import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { beforeEach, expect, it, onTestFinished, vi } from "vitest";

import { UpdateNews } from "./update-news";

let directory: string;

beforeEach(async () => {
  directory = await mkdtemp(path.join(os.tmpdir(), "composer-update-news-"));
  onTestFinished(() => rm(directory, { recursive: true, force: true }));
});

async function open(version: string, isWelcomeDue = false): Promise<UpdateNews> {
  const news = new UpdateNews(directory, version);
  await news.restore({ isWelcomeDue });
  return news;
}

it("has news after each update until someone saw it, also after a restart", async () => {
  // Someone who had Composer before it kept its version.
  expect((await open("0.1.10")).isUnseen()).toBe(true);
  const news = await open("0.1.10");
  expect(news.isUnseen()).toBe(true);
  await news.markSeen();
  expect(news.isUnseen()).toBe(false);
  expect((await open("0.1.10")).isUnseen()).toBe(false);
  expect((await open("0.1.11")).isUnseen()).toBe(true);
});

it("stops after three days if nobody looks, also while Composer stays open", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  onTestFinished(() => void vi.useRealTimers());
  const news = await open("0.1.10");
  vi.setSystemTime(Date.now() + 2.9 * 24 * 60 * 60 * 1000);
  expect(news.isUnseen()).toBe(true);
  vi.setSystemTime(Date.now() + 0.2 * 24 * 60 * 60 * 1000);
  expect(news.isUnseen()).toBe(false);
  expect((await open("0.1.10")).isUnseen()).toBe(false);
});

it("has no news for someone who just installed Composer", async () => {
  expect((await open("0.1.10", true)).isUnseen()).toBe(false);
  expect((await open("0.1.10")).isUnseen()).toBe(false);
});
