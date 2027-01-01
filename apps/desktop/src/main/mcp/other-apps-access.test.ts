import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { EditorMcpServer } from "./editor-mcp-server";
import { OtherAppsAccess } from "./other-apps-access";

let directory: string;
const servers: EditorMcpServer[] = [];

beforeEach(async () => {
  directory = await mkdtemp(path.join(os.tmpdir(), "composer-other-apps-"));
});
afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => server.stop()));
  await rm(directory, { recursive: true, force: true });
});

/** As when Composer starts. */
async function open(): Promise<OtherAppsAccess> {
  const callTool = vi.fn();
  const server = new EditorMcpServer({ appVersion: "9.8.7", port: 0, callTool, connect: () => ({ callTool }) });
  servers.push(server);
  const access = new OtherAppsAccess(directory, server);
  await access.restore();
  return access;
}

it("lets other apps in until someone turns that off, and remembers it", async () => {
  const access = await open();
  const { isAllowed, url } = access.getStatus();
  expect(isAllowed).toBe(true);
  expect((await fetch(url!)).status).toBe(405);

  await access.setAllowed(false);
  expect(access.getStatus()).toEqual({ isAllowed: false, isSaved: true, url: null });
  await expect(fetch(url!)).rejects.toThrow();

  const reopened = await open();
  expect(reopened.getStatus()).toEqual({ isAllowed: false, isSaved: true, url: null });
  await reopened.setAllowed(true);
  expect(reopened.getStatus().url).not.toBeNull();
  expect((await open()).getStatus().isAllowed).toBe(true);
});

it("ends with the last choice when it changes quickly", async () => {
  const access = await open();
  await Promise.all([access.setAllowed(false), access.setAllowed(true), access.setAllowed(false)]);
  expect(access.getStatus()).toEqual({ isAllowed: false, isSaved: true, url: null });
  expect(JSON.parse(await readFile(path.join(directory, "other-apps.json"), "utf8"))).toMatchObject({ allowed: false });
});

it("keeps other apps out when the saved choice can't be read", async () => {
  await writeFile(path.join(directory, "other-apps.json"), "{");
  expect((await open()).getStatus()).toEqual({ isAllowed: false, isSaved: true, url: null });
});

it("keeps other apps out even if that can't be saved", async () => {
  const access = await open();
  await mkdir(path.join(directory, "other-apps.json"));
  expect(await access.setAllowed(false)).toEqual({ isAllowed: false, isSaved: false, url: null });
});
