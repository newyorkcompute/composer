import { describe, expect, it, vi, beforeEach } from "vitest";

import {
  createMusicFinetuneProviderFailureEnvelope,
  isFinetuneProfileNotFoundFailure,
} from "@composer/desktop/shared/music-finetune-schema";
import {
  FINETUNE_PROFILE_VERIFICATION_TTL_MS,
  MIN_FINETUNE_STRENGTH,
} from "@composer/desktop/shared/music-finetune-constants";
import {
  finetuneSelectionToProviderFields,
  MusicFinetuneSelectionService,
} from "./music-finetune-selection-service";

const completedProfile = {
  id: "ft_123",
  name: "Ready",
  primaryGenre: "ambient",
  tags: [],
  status: "completed" as const,
  visibility: "private" as const,
  createdBy: "self" as const,
};

describe("MusicFinetuneSelectionService", () => {
  const store = {
    get: vi.fn(),
    set: vi.fn(),
    clear: vi.fn(),
  };
  const finetuneService = {
    getFinetune: vi.fn(),
    listFinetunes: vi.fn(),
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("clears selection only on definitive 404 during reconcile", async () => {
    store.get.mockResolvedValue({ finetuneId: "ft_missing", strength: 1 });
    finetuneService.getFinetune.mockResolvedValue(
      createMusicFinetuneProviderFailureEnvelope("Not found.", {
        httpStatus: 404,
      }),
    );
    const service = new MusicFinetuneSelectionService(
      store as never,
      finetuneService as never,
    );

    await expect(service.reconcileSelectionAfterSuccessfulList()).resolves.toBe(true);
    expect(store.clear).toHaveBeenCalledOnce();
  });

  it("does not clear selection on transient provider failures", async () => {
    store.get.mockResolvedValue({ finetuneId: "ft_123", strength: 1 });
    finetuneService.getFinetune.mockResolvedValue(
      createMusicFinetuneProviderFailureEnvelope("Rate limited.", {
        httpStatus: 429,
      }),
    );
    const service = new MusicFinetuneSelectionService(
      store as never,
      finetuneService as never,
    );

    await expect(service.reconcileSelectionAfterSuccessfulList()).resolves.toBe(false);
    expect(store.clear).not.toHaveBeenCalled();
  });

  it("uses verification cache within TTL", async () => {
    store.get.mockResolvedValue({ finetuneId: "ft_123", strength: 0.6 });
    finetuneService.getFinetune.mockResolvedValue(completedProfile);
    const now = 1_000;
    const service = new MusicFinetuneSelectionService(
      store as never,
      finetuneService as never,
      () => now,
    );

    await service.setSelection({ finetuneId: "ft_123", strength: 0.6 });
    finetuneService.getFinetune.mockClear();

    await expect(service.resolveForGeneration()).resolves.toEqual({
      finetuneId: "ft_123",
      strength: 0.6,
    });
    expect(finetuneService.getFinetune).not.toHaveBeenCalled();
  });

  it("re-resolves when selection changes during cache read", async () => {
    finetuneService.getFinetune.mockImplementation(async (id: string) => ({
      ...completedProfile,
      id,
    }));
    store.get
      .mockResolvedValueOnce({ finetuneId: "ft_123", strength: 0.6 })
      .mockResolvedValueOnce({ finetuneId: "ft_999", strength: 0.4 })
      .mockResolvedValue({ finetuneId: "ft_999", strength: 0.4 });
    const service = new MusicFinetuneSelectionService(
      store as never,
      finetuneService as never,
      () => 1_000,
    );

    await service.setSelection({ finetuneId: "ft_123", strength: 0.6 });
    finetuneService.getFinetune.mockClear();

    await expect(service.resolveForGeneration()).resolves.toEqual({
      finetuneId: "ft_999",
      strength: 0.4,
    });
    expect(finetuneService.getFinetune).toHaveBeenCalledWith("ft_999");
  });

  it("revalidates after cache expiry", async () => {
    store.get.mockResolvedValue({ finetuneId: "ft_123", strength: 0.6 });
    finetuneService.getFinetune.mockResolvedValue(completedProfile);
    let now = 0;
    const service = new MusicFinetuneSelectionService(
      store as never,
      finetuneService as never,
      () => now,
    );

    await service.setSelection({ finetuneId: "ft_123", strength: 0.6 });
    now = FINETUNE_PROFILE_VERIFICATION_TTL_MS + 1;
    finetuneService.getFinetune.mockClear();

    await service.resolveForGeneration();
    expect(finetuneService.getFinetune).toHaveBeenCalledOnce();
  });

  it("requires owned profiles for assertOwnedProfile", async () => {
    finetuneService.getFinetune.mockResolvedValue({
      ...completedProfile,
      createdBy: "workspace",
    });
    const service = new MusicFinetuneSelectionService(
      store as never,
      finetuneService as never,
    );
    await expect(service.assertOwnedProfile("ft_123")).rejects.toThrow(/own sound profiles/);
  });

  it("identifies not-found failures", () => {
    expect(
      isFinetuneProfileNotFoundFailure(
        createMusicFinetuneProviderFailureEnvelope("missing", { httpStatus: 404 }),
      ),
    ).toBe(true);
  });

  it("persists later selection intent when provider GETs resolve out of order", async () => {
    let resolveA: () => void = () => {};
    let resolveB: () => void = () => {};
    const gateA = new Promise<void>((resolve) => {
      resolveA = resolve;
    });
    const gateB = new Promise<void>((resolve) => {
      resolveB = resolve;
    });

    finetuneService.getFinetune.mockImplementation(async (id: string) => {
      if (id === "ft_a") {
        await gateA;
        return { ...completedProfile, id: "ft_a" };
      }
      if (id === "ft_b") {
        await gateB;
        return { ...completedProfile, id: "ft_b" };
      }
      return completedProfile;
    });
    store.set.mockResolvedValue(undefined);

    const service = new MusicFinetuneSelectionService(
      store as never,
      finetuneService as never,
    );

    const setA = service.setSelection({ finetuneId: "ft_a", strength: 0.5 });
    const setB = service.setSelection({ finetuneId: "ft_b", strength: 0.7 });

    resolveB();
    await Promise.resolve();
    resolveA();
    await Promise.all([setA, setB]);

    expect(store.set).toHaveBeenLastCalledWith({
      finetuneId: "ft_b",
      strength: 0.7,
    });
  });

  it("continues accepting selection writes after a failed mutation", async () => {
    store.set
      .mockRejectedValueOnce(new Error("disk full"))
      .mockResolvedValue(undefined);
    finetuneService.getFinetune.mockResolvedValue(completedProfile);
    const service = new MusicFinetuneSelectionService(
      store as never,
      finetuneService as never,
    );

    await expect(
      service.setSelection({ finetuneId: "ft_fail", strength: 0.1 }),
    ).rejects.toThrow("disk full");
    await expect(
      service.setSelection({ finetuneId: "ft_ok", strength: 0.2 }),
    ).resolves.toEqual({ finetuneId: "ft_ok", strength: 0.2 });
  });

  it("serializes clear after a concurrent setSelection call", async () => {
    finetuneService.getFinetune.mockImplementation(async (id: string) => ({
      ...completedProfile,
      id,
    }));
    store.set.mockResolvedValue(undefined);
    store.get.mockResolvedValue(null);
    store.clear.mockResolvedValue(undefined);

    const service = new MusicFinetuneSelectionService(
      store as never,
      finetuneService as never,
    );

    await service.setSelection({ finetuneId: "ft_123", strength: 0.8 });
    const clearPromise = service.clearSelection();
    const setPromise = service.setSelection({ finetuneId: "ft_456", strength: 0.3 });
    await Promise.all([clearPromise, setPromise]);

    expect(store.set).toHaveBeenLastCalledWith({
      finetuneId: "ft_456",
      strength: 0.3,
    });
  });

  it("clears selection only when compare-and-clear matches the expected id", async () => {
    store.get.mockResolvedValue({ finetuneId: "ft_a", strength: 0.8 });
    store.clear.mockResolvedValue(undefined);
    const service = new MusicFinetuneSelectionService(
      store as never,
      finetuneService as never,
    );

    await expect(service.clearSelectionIfMatches("ft_a")).resolves.toBeNull();
    expect(store.clear).toHaveBeenCalledOnce();
  });

  it("returns the current selection without clearing on compare-and-clear mismatch", async () => {
    store.get.mockResolvedValue({ finetuneId: "ft_b", strength: 0.9 });
    const service = new MusicFinetuneSelectionService(
      store as never,
      finetuneService as never,
    );

    await expect(service.clearSelectionIfMatches("ft_a")).resolves.toEqual({
      finetuneId: "ft_b",
      strength: 0.9,
    });
    expect(store.clear).not.toHaveBeenCalled();
  });

  it("preserves newer selection when stale missing-id compare-and-clear runs later", async () => {
    finetuneService.getFinetune.mockImplementation(async (id: string) => ({
      ...completedProfile,
      id,
    }));
    store.set.mockResolvedValue(undefined);
    store.get.mockResolvedValue({ finetuneId: "ft_b", strength: 0.9 });
    const service = new MusicFinetuneSelectionService(
      store as never,
      finetuneService as never,
    );

    await service.setSelection({ finetuneId: "ft_b", strength: 0.9 });
    await expect(service.clearSelectionIfMatches("ft_a")).resolves.toEqual({
      finetuneId: "ft_b",
      strength: 0.9,
    });
    expect(store.clear).not.toHaveBeenCalled();
  });

  it("clears unconditionally for manual clearSelection", async () => {
    store.get.mockResolvedValue({ finetuneId: "ft_a", strength: 0.8 });
    store.clear.mockResolvedValue(undefined);
    const service = new MusicFinetuneSelectionService(
      store as never,
      finetuneService as never,
    );

    await service.clearSelection();
    expect(store.clear).toHaveBeenCalledOnce();
  });

  it("rejects setSelection when strength is below the provider minimum", async () => {
    const service = new MusicFinetuneSelectionService(
      store as never,
      finetuneService as never,
    );

    await expect(
      service.setSelection({ finetuneId: "ft_123", strength: 0 }),
    ).rejects.toThrow();
  });
});

describe("finetuneSelectionToProviderFields", () => {
  it("never emits finetune_strength below the provider minimum", () => {
    expect(
      finetuneSelectionToProviderFields({
        finetuneId: "ft_123",
        strength: 0,
      }),
    ).toEqual({
      finetune_id: "ft_123",
      finetune_strength: MIN_FINETUNE_STRENGTH,
    });
  });
});
