import { describe, expect, it, vi } from "vitest";

import { DEMO_PROJECT } from "@composer/song";
import { createAppState } from "../test/ipc-handlers";
import type { MainAppState } from "./ipc/types";
import { restoreVersion } from "./restore-version";

async function restore(
  state: Partial<MainAppState>,
  readVersion = vi.fn(async () => DEMO_PROJECT),
  save = vi.fn(async () => true),
) {
  const notifyVersionRestored = vi.fn();
  const dialogError = vi.fn(async () => undefined);
  await restoreVersion({
    projectService: {
      getGeneration: () => ({ projectGeneration: 4 }),
      readVersion,
    } as never,
    appState: createAppState(state),
    pendingChanges: { save } as never,
    fileName: "version",
    notifyVersionRestored,
    dialogError,
  });
  return { save, readVersion, notifyVersionRestored, dialogError };
}

describe("restoreVersion", () => {
  it("saves the latest changes before it reads the version", async () => {
    const { save, readVersion, notifyVersionRestored } = await restore({
      projectContentDirty: true,
    });

    expect(save.mock.invocationCallOrder[0]).toBeLessThan(
      readVersion.mock.invocationCallOrder[0]!,
    );
    expect(notifyVersionRestored).toHaveBeenCalledWith({
      project: DEMO_PROJECT,
      projectGeneration: 4,
    });
  });

  it("keeps the song when its latest changes can't be saved", async () => {
    const { readVersion, notifyVersionRestored, dialogError } = await restore(
      { projectContentDirty: true },
      undefined,
      vi.fn(async () => false),
    );

    expect(readVersion).not.toHaveBeenCalled();
    expect(notifyVersionRestored).not.toHaveBeenCalled();
    expect(dialogError).toHaveBeenCalledOnce();
  });

  it("waits for the assistant", async () => {
    const { readVersion, dialogError } = await restore({ previewActive: true });

    expect(readVersion).not.toHaveBeenCalled();
    expect(dialogError).toHaveBeenCalledWith("Assistant still working", expect.any(String));
  });

  it("leaves the song alone when the version can't be read", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { notifyVersionRestored, dialogError } = await restore(
      {},
      vi.fn(async () => {
        throw new Error("damaged");
      }),
    );

    expect(notifyVersionRestored).not.toHaveBeenCalled();
    expect(dialogError).toHaveBeenCalledOnce();
    vi.restoreAllMocks();
  });
});
