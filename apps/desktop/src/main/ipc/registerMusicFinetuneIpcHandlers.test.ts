import { describe, expect, it, vi, beforeEach } from "vitest";

import { MusicCancelledError } from "@composer/desktop/shared/music-errors";
import {
  createMusicFinetuneCreateCancelledEnvelope,
  createMusicFinetuneCreateConfirmationRequiredEnvelope,
  createMusicFinetuneProviderFailureEnvelope,
} from "@composer/desktop/shared/music-finetune-schema";

const { ipcMainHandle, pickFinetuneTrainingFiles } = vi.hoisted(() => ({
  ipcMainHandle: vi.fn(),
  pickFinetuneTrainingFiles: vi.fn(),
}));

vi.mock("electron", () => ({
  ipcMain: {
    handle: ipcMainHandle,
  },
}));

vi.mock("../music-finetune-training-picker", () => ({
  pickFinetuneTrainingFiles,
}));

describe("registerMusicFinetuneIpcHandlers", () => {
  const trustedWindow = vi.fn((_event: unknown) => ({}));
  const finetuneService = {
    listFinetunes: vi.fn(),
    getFinetune: vi.fn(),
    updateFinetune: vi.fn(),
    deleteFinetune: vi.fn(),
    withSignal: vi.fn(),
    createFinetune: vi.fn(),
  };
  const selectionService = {
    reconcileSelectionAfterSuccessfulList: vi.fn(),
    getSelection: vi.fn(),
    setSelection: vi.fn(),
    clearSelection: vi.fn(),
    clearSelectionIfDeleted: vi.fn(),
    assertOwnedProfile: vi.fn(),
    invalidateVerification: vi.fn(),
  };

  beforeEach(async () => {
    vi.clearAllMocks();
    ipcMainHandle.mockClear();
    finetuneService.withSignal.mockReturnValue(finetuneService);
    const { registerMusicFinetuneIpcHandlers } = await import(
      "./registerMusicFinetuneIpcHandlers"
    );
    registerMusicFinetuneIpcHandlers(
      trustedWindow as never,
      finetuneService as never,
      selectionService as never,
    );
  });

  it("skips reconcile when list fails", async () => {
    finetuneService.listFinetunes.mockResolvedValue(
      createMusicFinetuneProviderFailureEnvelope("Forbidden", { httpStatus: 403 }),
    );
    const listHandler = ipcMainHandle.mock.calls.find(
      ([channel]) => channel === "music:finetune:list",
    )?.[1] as (event: unknown, input: unknown) => Promise<unknown>;

    await listHandler({}, {});
    expect(selectionService.reconcileSelectionAfterSuccessfulList).not.toHaveBeenCalled();
  });

  it("returns cancelled envelope for aborted create", async () => {
    pickFinetuneTrainingFiles.mockResolvedValue([{ fileName: "a.mp3", bytes: new Uint8Array([1]) }]);
    finetuneService.createFinetune.mockResolvedValue(new MusicCancelledError());
    const createHandler = ipcMainHandle.mock.calls.find(
      ([channel]) => channel === "music:finetune:create",
    )?.[1] as (event: unknown, input: unknown) => Promise<unknown>;

    const outcome = await createHandler({}, {
      requestId: "00000000-0000-4000-8000-000000000001",
      name: "Valid Name",
      primaryGenre: "ambient",
      confirmOwnership: true,
      confirmTrainingCost: true,
    });
    expect(outcome).toEqual(createMusicFinetuneCreateCancelledEnvelope());
  });

  it("returns cancelled envelope when picker throws MusicCancelledError", async () => {
    pickFinetuneTrainingFiles.mockRejectedValue(new MusicCancelledError());
    const createHandler = ipcMainHandle.mock.calls.find(
      ([channel]) => channel === "music:finetune:create",
    )?.[1] as (event: unknown, input: unknown) => Promise<unknown>;

    const outcome = await createHandler({}, {
      requestId: "00000000-0000-4000-8000-000000000001",
      name: "Valid Name",
      primaryGenre: "ambient",
      confirmOwnership: true,
      confirmTrainingCost: true,
    });
    expect(outcome).toEqual(createMusicFinetuneCreateCancelledEnvelope());
    expect(finetuneService.createFinetune).not.toHaveBeenCalled();
  });

  it("requires owned profile before update", async () => {
    selectionService.assertOwnedProfile.mockResolvedValue(
      createMusicFinetuneProviderFailureEnvelope("Forbidden", { httpStatus: 403 }),
    );
    const updateHandler = ipcMainHandle.mock.calls.find(
      ([channel]) => channel === "music:finetune:update",
    )?.[1] as (event: unknown, input: unknown) => Promise<unknown>;

    const outcome = await updateHandler({}, {
      id: "ft_workspace",
      name: "Updated",
    });
    expect(outcome).toMatchObject({ httpStatus: 403 });
    expect(finetuneService.updateFinetune).not.toHaveBeenCalled();
  });

  it("returns confirmation required before picker", async () => {
    const createHandler = ipcMainHandle.mock.calls.find(
      ([channel]) => channel === "music:finetune:create",
    )?.[1] as (event: unknown, input: unknown) => Promise<unknown>;

    const outcome = await createHandler({}, {
      requestId: "00000000-0000-4000-8000-000000000001",
      name: "Valid Name",
      primaryGenre: "ambient",
      confirmOwnership: false,
      confirmTrainingCost: false,
    });
    expect(outcome).toEqual(
      createMusicFinetuneCreateConfirmationRequiredEnvelope(),
    );
    expect(pickFinetuneTrainingFiles).not.toHaveBeenCalled();
  });
});
