import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { beforeEach, expect, it, onTestFinished } from "vitest";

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

it("has news once after each update, for one window", async () => {
  // Someone who had Composer before it kept its version.
  const news = await open("0.1.10");
  expect(news.take()).toBe(true);
  expect(news.take()).toBe(false);
  expect((await open("0.1.10")).take()).toBe(false);
  expect((await open("0.1.11")).take()).toBe(true);
});

it("has no news for someone who just installed Composer", async () => {
  expect((await open("0.1.10", true)).take()).toBe(false);
  expect((await open("0.1.10")).take()).toBe(false);
});
