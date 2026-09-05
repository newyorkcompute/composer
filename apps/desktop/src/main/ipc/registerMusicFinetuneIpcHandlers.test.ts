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
    clearSelectionIfMatches: vi.fn(),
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

  it("treats ownership precheck 404 as idempotent delete", async () => {
    selectionService.assertOwnedProfile.mockResolvedValue(
      createMusicFinetuneProviderFailureEnvelope("Not found.", { httpStatus: 404 }),
    );
    const deleteHandler = ipcMainHandle.mock.calls.find(
      ([channel]) => channel === "music:finetune:delete",
    )?.[1] as (event: unknown, id: unknown) => Promise<unknown>;

    const outcome = await deleteHandler({}, "ft_missing");
    expect(outcome).toEqual({ deleted: true });
    expect(finetuneService.deleteFinetune).not.toHaveBeenCalled();
    expect(selectionService.clearSelectionIfDeleted).toHaveBeenCalledWith(
      "ft_missing",
    );
    expect(selectionService.invalidateVerification).toHaveBeenCalledWith(
      "ft_missing",
    );
  });

  it("returns forbidden from ownership precheck without clearing selection", async () => {
    selectionService.assertOwnedProfile.mockResolvedValue(
      createMusicFinetuneProviderFailureEnvelope("Forbidden", { httpStatus: 403 }),
    );
    const deleteHandler = ipcMainHandle.mock.calls.find(
      ([channel]) => channel === "music:finetune:delete",
    )?.[1] as (event: unknown, id: unknown) => Promise<unknown>;

    const outcome = await deleteHandler({}, "ft_forbidden");
    expect(outcome).toMatchObject({ httpStatus: 403 });
    expect(finetuneService.deleteFinetune).not.toHaveBeenCalled();
    expect(selectionService.clearSelectionIfDeleted).not.toHaveBeenCalled();
  });

  it("clears selection when delete returns idempotent success", async () => {
    selectionService.assertOwnedProfile.mockResolvedValue({
      id: "ft_owned",
      name: "Owned",
      primaryGenre: "ambient",
      tags: [],
      status: "completed",
      visibility: "private",
      createdBy: "self",
    });
    finetuneService.deleteFinetune.mockResolvedValue({ deleted: true });
    const deleteHandler = ipcMainHandle.mock.calls.find(
      ([channel]) => channel === "music:finetune:delete",
    )?.[1] as (event: unknown, id: unknown) => Promise<unknown>;

    const outcome = await deleteHandler({}, "ft_owned");
    expect(outcome).toEqual({ deleted: true });
    expect(selectionService.clearSelectionIfDeleted).toHaveBeenCalledWith(
      "ft_owned",
    );
  });

  it("uses compare-and-clear when clear-selection includes expectedFinetuneId", async () => {
    selectionService.clearSelectionIfMatches.mockResolvedValue(null);
    const clearHandler = ipcMainHandle.mock.calls.find(
      ([channel]) => channel === "music:finetune:clear-selection",
    )?.[1] as (event: unknown, input: unknown) => Promise<unknown>;

    await expect(
      clearHandler({}, { expectedFinetuneId: "ft_missing" }),
    ).resolves.toBeNull();
    expect(selectionService.clearSelectionIfMatches).toHaveBeenCalledWith(
      "ft_missing",
    );
    expect(selectionService.clearSelection).not.toHaveBeenCalled();
  });

  it("clears selection unconditionally when clear-selection has no request", async () => {
    const clearHandler = ipcMainHandle.mock.calls.find(
      ([channel]) => channel === "music:finetune:clear-selection",
    )?.[1] as (event: unknown, input: unknown) => Promise<unknown>;

    await expect(clearHandler({}, undefined)).resolves.toBeNull();
    expect(selectionService.clearSelection).toHaveBeenCalledOnce();
    expect(selectionService.clearSelectionIfMatches).not.toHaveBeenCalled();
  });
});
