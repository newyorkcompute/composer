import {
  mkdir,
  mkdtemp,
  rm,
  symlink,
  unlink,
  writeFile,
} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

import {
  isPathInsideRoot,
  SampleLibraryService,
} from "./sample-library-service";

describe("isPathInsideRoot", () => {
  const root = path.resolve("/Users/me/Samples");

  it("accepts the root itself and nested files", () => {
    expect(isPathInsideRoot(root, root)).toBe(true);
    expect(
      isPathInsideRoot(root, path.join(root, "Drums", "kick.wav")),
    ).toBe(true);
  });

  it("rejects paths outside the root", () => {
    expect(
      isPathInsideRoot(root, path.resolve("/Users/me/Other/kick.wav")),
    ).toBe(false);
    expect(
      isPathInsideRoot(root, path.join(root, "..", "Other", "kick.wav")),
    ).toBe(false);
  });
});

describe("SampleLibraryService path gating", () => {
  it("rejects a cached entry replaced by a symlink outside its root", async () => {
    const directory = await mkdtemp(
      path.join(os.tmpdir(), "composer-sample-library-"),
    );
    const root = path.join(directory, "Samples");
    const sample = path.join(root, "kick.wav");
    const outside = path.join(directory, "outside.wav");

    try {
      await mkdir(root);
      await writeFile(outside, new Uint8Array([0x52, 0x49, 0x46, 0x46]));
      await writeFile(sample, new Uint8Array([0x52, 0x49, 0x46, 0x46]));
      await writeFile(
        path.join(directory, "sample-library.json"),
        JSON.stringify({
          roots: [
            {
              path: root,
              name: "Samples",
              addedAt: new Date(0).toISOString(),
            },
          ],
        }),
      );

      const service = new SampleLibraryService(directory);
      const scan = await service.listEntries();
      expect(scan.entries).toHaveLength(1);

      await unlink(sample);
      await symlink(outside, sample);

      await expect(service.readFile(scan.entries[0].id)).rejects.toThrow(
        "outside registered library folders",
      );
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});
