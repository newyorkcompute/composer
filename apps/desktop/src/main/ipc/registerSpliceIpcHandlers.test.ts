import { expect, it, vi } from "vitest";

import { IPC_CHANNELS } from "../../shared/ipc";
import { invoke } from "../../test/ipc-handlers";
import { registerSpliceIpcHandlers } from "./registerSpliceIpcHandlers";

vi.mock("electron", async () => ({
  ipcMain: (await import("../../test/ipc-handlers")).ipcMain,
}));

it("spends no credit on a sound for a project that is no longer open", async () => {
  const download = vi.fn();
  const assertCurrentGeneration = vi.fn(() => {
    throw new Error("The project changed.");
  });
  registerSpliceIpcHandlers(
    vi.fn(),
    { download } as never,
    { assertCurrentGeneration } as never,
  );

  await expect(
    invoke(
      IPC_CHANNELS.spliceImportSound,
      { id: "acceda74-af55-443a-ae22-5b56172fca3e", name: "loop.wav" },
      { projectGeneration: 2 },
    ),
  ).rejects.toThrow("The project changed.");
  expect(assertCurrentGeneration).toHaveBeenCalledWith(2);
  expect(download).not.toHaveBeenCalled();
});
