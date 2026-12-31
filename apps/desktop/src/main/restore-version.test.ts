import { describe, expect, it, vi } from "vitest";

import { DEMO_PROJECT } from "@composer/song";
import { IPC_CHANNELS } from "../shared/ipc";
import { fakeProjectWindow } from "../test/ipc-handlers";
import type { ProjectWindowState } from "./project-window";
import { restoreVersion } from "./restore-version";

async function restore(
  state: Partial<ProjectWindowState>,
  readVersion = vi.fn(async () => DEMO_PROJECT),
  save = vi.fn(async () => true),
) {
  const { window, send, showError } = fakeProjectWindow(
    { projectService: { getGeneration: () => ({ projectGeneration: 4 }), readVersion } },
    { state, pendingChanges: { save } },
  );
  await restoreVersion(window, "version");
  return { save, readVersion, send, showError };
}

describe("restoreVersion", () => {
  it("saves the latest changes before it reads the version", async () => {
    const { save, readVersion, send } = await restore({
      projectContentDirty: true,
    });

    expect(save.mock.invocationCallOrder[0]).toBeLessThan(
      readVersion.mock.invocationCallOrder[0]!,
    );
    expect(send).toHaveBeenCalledWith(IPC_CHANNELS.versionRestored, {
      project: DEMO_PROJECT,
      projectGeneration: 4,
    });
  });

  it("keeps the song when its latest changes can't be saved", async () => {
    const { readVersion, send, showError } = await restore(
      { projectContentDirty: true },
      undefined,
      vi.fn(async () => false),
    );

    expect(readVersion).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
    expect(showError).toHaveBeenCalledOnce();
  });

  it("waits for the assistant", async () => {
    const { readVersion, showError } = await restore({ previewActive: true });

    expect(readVersion).not.toHaveBeenCalled();
    expect(showError).toHaveBeenCalledWith("Assistant still working", expect.any(String));
  });

  it("leaves the song alone when the version can't be read", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { send, showError } = await restore(
      {},
      vi.fn(async () => {
        throw new Error("damaged");
      }),
    );

    expect(send).not.toHaveBeenCalled();
    expect(showError).toHaveBeenCalledOnce();
    vi.restoreAllMocks();
  });
});
