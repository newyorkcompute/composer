import {
  mkdir,
  mkdtemp,
  readdir,
  readlink,
  realpath,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  AssetPathError,
  assertRelativeAssetPath,
  copyProjectAsset,
  deleteProjectAsset,
  readProjectAsset,
  writeProjectAsset,
} from "./project-asset-write";

const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), "composer-asset-write-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe("assertRelativeAssetPath", () => {
  it("rejects paths outside assets", () => {
    expect(() => assertRelativeAssetPath("../escape.wav")).toThrow(AssetPathError);
    expect(() => assertRelativeAssetPath("/tmp/evil.wav")).toThrow(AssetPathError);
  });
});

describe("writeProjectAsset", () => {
  it("writes inside the assets directory", async () => {
    const root = await makeTempDir();
    const relative = await writeProjectAsset(
      root,
      "assets/safe.wav",
      Uint8Array.from([1, 2, 3]),
    );

    expect(relative).toBe("assets/safe.wav");
    const written = await realpath(path.join(root, relative));
    expect(written.startsWith(await realpath(path.join(root, "assets")))).toBe(true);
  });

  it("writes nested files under the assets root", async () => {
    const root = await makeTempDir();
    await expect(
      writeProjectAsset(root, "assets/nested/safe.wav", Uint8Array.from([1])),
    ).resolves.toBe("assets/nested/safe.wav");
  });

  it("rejects symlinked parent directories", async () => {
    const root = await makeTempDir();
    const outside = await makeTempDir();
    const linkParent = path.join(root, "assets", "linked");
    await mkdir(path.dirname(linkParent), { recursive: true });
    await symlink(outside, linkParent);
    expect(await readlink(linkParent)).toBe(outside);

    await expect(
      writeProjectAsset(root, "assets/linked/escape.wav", Uint8Array.from([9])),
    ).rejects.toThrow(AssetPathError);
  });
});

describe("deleteProjectAsset", () => {
  it("deletes only files inside assets", async () => {
    const root = await makeTempDir();
    const relative = "assets/delete-me.wav";
    const target = path.join(root, relative);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, Buffer.from([1]));

    await deleteProjectAsset(root, relative);
    await expect(realpath(target)).rejects.toThrow();
  });

  it("rejects a symlinked assets root even when it points inside the project", async () => {
    const root = await makeTempDir();
    const realAssets = path.join(root, "real-assets");
    await mkdir(realAssets);
    await writeFile(path.join(realAssets, "staged.wav"), Buffer.from([1]));
    await symlink(realAssets, path.join(root, "assets"));

    await expect(
      deleteProjectAsset(root, "assets/staged.wav"),
    ).rejects.toThrow(AssetPathError);
    await expect(
      realpath(path.join(realAssets, "staged.wav")),
    ).resolves.toContain("real-assets/staged.wav");
  });

  it("rejects files reached through symlinked asset subdirectories", async () => {
    const root = await makeTempDir();
    const realAssets = path.join(root, "assets");
    const nested = path.join(realAssets, "real-nested");
    await mkdir(nested, { recursive: true });
    await writeFile(path.join(nested, "staged.wav"), Buffer.from([1]));
    await symlink(nested, path.join(realAssets, "linked"));

    await expect(
      deleteProjectAsset(root, "assets/linked/staged.wav"),
    ).rejects.toThrow(AssetPathError);
  });
});

describe("copyProjectAsset", () => {
  it("copies an asset, replacing an older copy", async () => {
    const sourceRoot = await makeTempDir();
    const targetRoot = await makeTempDir();
    await writeProjectAsset(targetRoot, "assets/take.wav", Uint8Array.from([9]));
    await writeProjectAsset(sourceRoot, "assets/take.wav", Uint8Array.from([1, 2, 3]));

    await copyProjectAsset(sourceRoot, targetRoot, "assets/take.wav");

    expect(Array.from(await readProjectAsset(targetRoot, "assets/take.wav", 1024))).toEqual([
      1, 2, 3,
    ]);
    expect(await readdir(path.join(targetRoot, "assets"))).toEqual(["take.wav"]);
  });

  it("removes its private temporary file when atomic replacement fails", async () => {
    const sourceRoot = await makeTempDir();
    const targetRoot = await makeTempDir();
    const relativePath = "assets/take.wav";
    await writeProjectAsset(
      sourceRoot,
      relativePath,
      Uint8Array.from([1, 2, 3]),
    );
    await mkdir(path.join(targetRoot, relativePath), { recursive: true });

    await expect(
      copyProjectAsset(sourceRoot, targetRoot, relativePath),
    ).rejects.toThrow();

    const targetEntries = await readdir(
      path.join(targetRoot, "assets"),
    );
    expect(
      targetEntries.filter((entry) => entry.includes(".copy-")),
    ).toEqual([]);
  });
});

describe("readProjectAsset", () => {
  it("reads validated assets into memory", async () => {
    const root = await makeTempDir();
    await writeProjectAsset(root, "assets/read-me.wav", Uint8Array.from([1, 2, 3]));

    const data = await readProjectAsset(root, "assets/read-me.wav", 1024);
    expect(Array.from(data)).toEqual([1, 2, 3]);
  });

  it("rejects traversal paths", async () => {
    const root = await makeTempDir();
    await expect(
      readProjectAsset(root, "../escape.wav", 1024),
    ).rejects.toThrow(AssetPathError);
  });

  it("rejects symlinked asset files", async () => {
    const root = await makeTempDir();
    const outside = await makeTempDir();
    await writeFile(path.join(outside, "linked.wav"), Buffer.from([9]));
    const linkPath = path.join(root, "assets", "linked.wav");
    await mkdir(path.dirname(linkPath), { recursive: true });
    await symlink(path.join(outside, "linked.wav"), linkPath);

    await expect(
      readProjectAsset(root, "assets/linked.wav", 1024),
    ).rejects.toThrow(AssetPathError);
  });

  it("rejects assets larger than the configured limit", async () => {
    const root = await makeTempDir();
    await writeProjectAsset(root, "assets/huge.wav", Uint8Array.from([1, 2, 3]));

    await expect(
      readProjectAsset(root, "assets/huge.wav", 2),
    ).rejects.toThrow(/exceeds the .* MB limit/i);
  });

  it("aborts in-flight reads when the signal is cancelled", async () => {
    const root = await makeTempDir();
    const payload = new Uint8Array(256 * 1024);
    payload.fill(7);
    await writeProjectAsset(root, "assets/large.wav", payload);

    const controller = new AbortController();
    controller.abort();
    await expect(
      readProjectAsset(root, "assets/large.wav", payload.byteLength, controller.signal),
    ).rejects.toMatchObject({ name: "AbortError" });
  });
});
