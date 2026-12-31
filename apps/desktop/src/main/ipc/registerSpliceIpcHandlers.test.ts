import { expect, it, vi } from "vitest";

import { IPC_CHANNELS } from "../../shared/ipc";
import { fakeProjectWindow, invoke } from "../../test/ipc-handlers";
import { registerSpliceIpcHandlers } from "./registerSpliceIpcHandlers";

vi.mock("electron", async () => ({
  ipcMain: (await import("../../test/ipc-handlers")).ipcMain,
}));

it("spends no credit on a sound for a project that is no longer open", async () => {
  const download = vi.fn();
  const count = vi.fn();
  const assertCurrentGeneration = vi.fn(() => {
    throw new Error("The project changed.");
  });
  registerSpliceIpcHandlers(
    () => fakeProjectWindow({ projectService: { assertCurrentGeneration } }).window,
    { download } as never,
    count,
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
  expect(count).not.toHaveBeenCalled();
});

it("counts a sound that was added, but not one that needs a plan", async () => {
  const download = vi.fn().mockResolvedValueOnce({ needsPlan: true }).mockResolvedValue({ name: "loop.wav" });
  const count = vi.fn();
  registerSpliceIpcHandlers(
    () =>
      fakeProjectWindow({
        projectService: { assertCurrentGeneration: vi.fn(), importAudioFromBytes: vi.fn() },
      }).window,
    { download } as never,
    count,
  );
  const add = () =>
    invoke(
      IPC_CHANNELS.spliceImportSound,
      { id: "acceda74-af55-443a-ae22-5b56172fca3e", name: "loop.wav" },
      { projectGeneration: 2 },
    );

  await add();
  expect(count).not.toHaveBeenCalled();
  await add();
  expect(count).toHaveBeenCalledExactlyOnceWith("feature used", { feature: "splice" });
});
