import { mkdir, symlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { fetchFile, showOpenDialog } = vi.hoisted(() => ({
  fetchFile: vi.fn(async (_url: string) => new Response("audio")),
  showOpenDialog: vi.fn(),
}));

vi.mock("electron", () => ({
  BrowserWindow: class BrowserWindow {},
  dialog: { showOpenDialog, showSaveDialog: vi.fn(), showMessageBox: vi.fn() },
  net: { fetch: fetchFile },
}));

import { DEMO_PROJECT } from "@composer/song";
import { createProjectFile } from "@composer/song/project-file";
import { createTestProjectService } from "../test/project-service";
import { tempDirMaker } from "../test/temp-dirs";
import { ASSETS_DIRECTORY, PROJECT_FILENAME } from "./recovery-autosave";

const makeTempDir = tempDirMaker();

async function openProjectWith(prepare: (assets: string) => Promise<void>) {
  const directory = path.join(await makeTempDir(), "Song.composer-project");
  const assets = path.join(directory, ASSETS_DIRECTORY);
  await mkdir(assets, { recursive: true });
  await writeFile(path.join(directory, PROJECT_FILENAME), JSON.stringify(createProjectFile(DEMO_PROJECT)));
  await prepare(assets);
  const service = createTestProjectService(await makeTempDir());
  await service.initialize();
  showOpenDialog.mockResolvedValue({ canceled: false, filePaths: [directory] });
  await service.open({} as never);
  return { service, assets };
}

beforeEach(() => fetchFile.mockClear());

describe("audio that the window asks for", () => {
  it("comes from the open project", async () => {
    const { service, assets } = await openProjectWith((folder) =>
      writeFile(path.join(folder, "my loop.wav"), "audio"),
    );
    const response = await service.getAssetResponse("composer-asset://local/assets/my%20loop.wav");
    expect(response.status).toBe(200);
    expect(fetchFile).toHaveBeenCalledWith(pathToFileURL(path.join(assets, "my loop.wav")).href);
  });

  it("is never read through a link that leads out of the project", async () => {
    const secret = path.join(await makeTempDir(), "secret.txt");
    await writeFile(secret, "secret");
    const { service } = await openProjectWith((folder) => symlink(secret, path.join(folder, "loop.wav")));
    expect((await service.getAssetResponse("composer-asset://local/assets/loop.wav")).status).toBe(400);
    expect(fetchFile).not.toHaveBeenCalled();
  });

  it.each([
    ["composer-asset://local/assets/gone.wav", 404],
    ["composer-asset://elsewhere/assets/loop.wav", 404],
    ["composer-asset://local/assets/%2E%2E%2Fproject.composer", 400],
  ])("is not found at %s", async (url, status) => {
    const { service } = await openProjectWith(async () => undefined);
    expect((await service.getAssetResponse(url)).status).toBe(status);
    expect(fetchFile).not.toHaveBeenCalled();
  });
});
