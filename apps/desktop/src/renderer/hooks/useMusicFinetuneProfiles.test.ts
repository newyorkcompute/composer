// @vitest-environment jsdom
import { renderHook, act } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  FINETUNE_LIST_POLL_INTERVAL_MS,
  FINETUNE_SELECTION_STRENGTH_DEBOUNCE_MS,
} from "../../shared/music-finetune-constants";
import {
  createMusicFinetuneProviderFailureEnvelope,
  type MusicFinetune,
} from "../../shared/music-finetune-schema";
import { useMusicFinetuneProfiles } from "./useMusicFinetuneProfiles";

function profile(overrides: Partial<MusicFinetune> = {}): MusicFinetune {
  return {
    id: "ft_pending",
    name: "Pending",
    primaryGenre: "ambient",
    tags: [],
    status: "pending",
    visibility: "private",
    createdBy: "self",
    ...overrides,
  };
}

type Selection = { finetuneId: string; strength: number };

function installFinetunes(profiles: MusicFinetune[], selection: Selection) {
  const api = {
    list: vi.fn(async () => ({ finetunes: profiles, hasMore: false })),
    get: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
    getSelection: vi.fn(async () => selection),
    setSelection: vi.fn(async (input: Selection) => input),
    clearSelection: vi.fn(async () => null),
    cancel: vi.fn(),
  };
  Object.assign(window, { composer: { music: { finetunes: api } } });
}

const finetunes = () =>
  window.composer.music.finetunes as unknown as Record<
    keyof typeof window.composer.music.finetunes,
    ReturnType<typeof vi.fn>
  >;

async function renderLoaded(useProfiles = useMusicFinetuneProfiles) {
  const hook = renderHook(() => useProfiles(true));
  await act(async () => {
    await Promise.resolve();
  });
  return hook;
}

describe("useMusicFinetuneProfiles", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    installFinetunes([profile()], { finetuneId: "ft_pending", strength: 0.8 });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("polls pending profiles without overlapping get calls", async () => {
    const get = finetunes().get;
    get.mockImplementation(async (id: string) => profile({ id }));
    const list = finetunes().list;
    const { unmount, result } = renderHook(() => useMusicFinetuneProfiles(true));

    await act(async () => {
      await Promise.resolve();
    });
    expect(list).toHaveBeenCalledTimes(1);
    expect(get).not.toHaveBeenCalled();

    let inFlight = 0;
    get.mockImplementation(async (id: string) => {
      inFlight += 1;
      expect(inFlight).toBeLessThanOrEqual(1);
      await new Promise((resolve) => {
        setTimeout(resolve, 20);
      });
      inFlight -= 1;
      return profile({ id });
    });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(FINETUNE_LIST_POLL_INTERVAL_MS + 20);
    });

    expect(get.mock.calls.length).toBeGreaterThan(0);
    expect(list.mock.calls.length).toBe(1);
    unmount();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(FINETUNE_LIST_POLL_INTERVAL_MS * 2);
    });
    const callsAfterUnmount = get.mock.calls.length;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(FINETUNE_LIST_POLL_INTERVAL_MS * 2);
    });
    expect(get.mock.calls.length).toBe(callsAfterUnmount);
    expect(result.current.profiles).toHaveLength(1);
  });

  it("preserves loaded pages while polling pending profiles", async () => {
    const list = finetunes().list;
    const get = finetunes().get;
    list
      .mockResolvedValueOnce({
        finetunes: [
          profile({ id: "ft_page_1", name: "Page one pending" }),
        ],
        hasMore: true,
        nextCursor: "cursor-2",
      })
      .mockResolvedValueOnce({
        finetunes: [
          profile({
            id: "ft_page_2",
            name: "Page two in progress",
            primaryGenre: "rock",
            status: "in_progress",
          }),
        ],
        hasMore: false,
      });
    get.mockImplementation(async (id: string) => profile({
      id,
      name: id === "ft_page_1" ? "Page one pending" : "Page two in progress",
      primaryGenre: id === "ft_page_1" ? "ambient" : "rock",
      status: id === "ft_page_1" ? "completed" : "in_progress",
    }));

    const { result } = await renderLoaded();
    await act(async () => {
      await result.current.loadMore();
    });

    expect(result.current.profiles.map((profile) => profile.id)).toEqual([
      "ft_page_1",
      "ft_page_2",
    ]);
    expect(result.current.hasMore).toBe(false);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(FINETUNE_LIST_POLL_INTERVAL_MS);
    });

    expect(list.mock.calls.length).toBe(2);
    expect(get).toHaveBeenCalledWith("ft_page_2");
    expect(result.current.profiles.map((profile) => profile.id)).toEqual([
      "ft_page_1",
      "ft_page_2",
    ]);
    expect(result.current.hasMore).toBe(false);
  });

  it("debounces strength persistence and uses displayed value", async () => {
    const setSelection = finetunes().setSelection;
    const { result } = await renderLoaded();

    act(() => {
      result.current.persistStrength(0.55);
    });
    expect(result.current.strength).toBe(0.55);
    expect(setSelection).not.toHaveBeenCalled();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(FINETUNE_SELECTION_STRENGTH_DEBOUNCE_MS);
    });

    expect(setSelection).toHaveBeenCalledWith({
      finetuneId: "ft_pending",
      strength: 0.55,
    });
  });

  it("resets pagination state when filters change", async () => {
    const list = finetunes().list;
    list.mockResolvedValueOnce({
      finetunes: [profile({ id: "ft_1", name: "One", primaryGenre: "pop", status: "completed" })],
      hasMore: true,
      nextCursor: "cursor-2",
    });
    const { result } = await renderLoaded();
    expect(result.current.hasMore).toBe(true);

    act(() => {
      result.current.setFilter({
        pageSize: 50,
        sort: "created_at",
        sortDirection: "desc",
        createdBy: "self",
      });
    });

    expect(result.current.profiles).toEqual([]);
    expect(result.current.hasMore).toBe(false);

    await act(async () => {
      await Promise.resolve();
    });

    expect(list.mock.calls.at(-1)?.[0]).toMatchObject({ createdBy: "self" });
  });

  it("shows feature unavailable state on initial 403 list response", async () => {
    const list = finetunes().list;
    list.mockResolvedValue(
      createMusicFinetuneProviderFailureEnvelope("Forbidden", { httpStatus: 403 }),
    );
    const { result } = await renderLoaded();
    expect(result.current.featureAvailability).toBe("unavailable");
    expect(result.current.profiles).toEqual([]);
  });

  it("reloads selection after successful refresh", async () => {
    const getSelection = finetunes().getSelection;
    getSelection.mockResolvedValue({
      finetuneId: "ft_pending",
      strength: 0.8,
    });
    const { result } = await renderLoaded();
    expect(result.current.selection?.finetuneId).toBe("ft_pending");
    const callsBeforeRefresh = getSelection.mock.calls.length;

    getSelection.mockResolvedValue({
      finetuneId: "ft_updated",
      strength: 0.9,
    });
    await act(async () => {
      await result.current.refresh();
    });

    expect(result.current.selection).toEqual({
      finetuneId: "ft_updated",
      strength: 0.9,
    });
    expect(result.current.strength).toBe(0.9);
    expect(getSelection.mock.calls.length).toBeGreaterThan(callsBeforeRefresh);
  });

  it("does not persist stale strength after selecting another profile", async () => {
    const setSelection = finetunes().setSelection;
    const list = finetunes().list;
    list.mockResolvedValue({
      finetunes: [
        profile({
          id: "ft_a",
          name: "Profile A",
          primaryGenre: "pop",
          status: "completed",
        }),
        profile({
          id: "ft_b",
          name: "Profile B",
          primaryGenre: "rock",
          status: "completed",
        }),
      ],
      hasMore: false,
    });
    const getSelection = finetunes().getSelection;
    getSelection.mockResolvedValue({ finetuneId: "ft_a", strength: 0.8 });
    setSelection.mockImplementation(
      async (input: { finetuneId: string; strength: number }) => input,
    );

    const { result } = await renderLoaded();

    act(() => {
      result.current.persistStrength(0.55);
    });
    await act(async () => {
      await result.current.selectProfile("ft_b", 0.9);
    });
    expect(result.current.selection?.finetuneId).toBe("ft_b");

    await act(async () => {
      await vi.advanceTimersByTimeAsync(FINETUNE_SELECTION_STRENGTH_DEBOUNCE_MS);
    });

    expect(setSelection).toHaveBeenCalledTimes(1);
    expect(setSelection).toHaveBeenCalledWith({
      finetuneId: "ft_b",
      strength: 0.9,
    });
  });

  it("preserves pending strength debounce across poll refresh", async () => {
    const setSelection = finetunes().setSelection;
    const getSelection = finetunes().getSelection;
    getSelection.mockResolvedValue({ finetuneId: "ft_pending", strength: 0.8 });

    const { result } = await renderLoaded();

    act(() => {
      result.current.persistStrength(0.55);
    });
    expect(result.current.strength).toBe(0.55);

    await act(async () => {
      await result.current.refresh();
    });

    expect(result.current.strength).toBe(0.55);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(FINETUNE_SELECTION_STRENGTH_DEBOUNCE_MS);
    });

    expect(setSelection).toHaveBeenCalledWith({
      finetuneId: "ft_pending",
      strength: 0.55,
    });
  });

  it("ignores stale async selection responses after a newer mutation", async () => {
    const setSelection = finetunes().setSelection;
    let resolveA: (value: { finetuneId: string; strength: number }) => void = () => {};
    const gateA = new Promise<{ finetuneId: string; strength: number }>((resolve) => {
      resolveA = resolve;
    });
    setSelection.mockImplementation(
      async (input: { finetuneId: string; strength: number }) => {
        if (input.finetuneId === "ft_a") {
          return gateA;
        }
        return input;
      },
    );

    const { result } = await renderLoaded();

    void result.current.selectProfile("ft_a", 0.5);
    await act(async () => {
      await result.current.selectProfile("ft_b", 0.9);
    });
    resolveA({ finetuneId: "ft_a", strength: 0.5 });
    await act(async () => {
      await Promise.resolve();
    });

    expect(result.current.selection?.finetuneId).toBe("ft_b");
    expect(result.current.strength).toBe(0.9);
  });

  it("clears saving state when selection persistence throws", async () => {
    const setSelection = finetunes().setSelection;
    setSelection.mockRejectedValueOnce(new Error("Disk write failed"));

    const { result } = await renderLoaded();

    await act(async () => {
      await result.current.selectProfile("ft_pending", 0.7);
    });

    expect(result.current.strengthSaveState).toBe("error");
    expect(result.current.error).toBe("Disk write failed");
  });

  it("clears saving state when debounced strength persistence throws", async () => {
    const setSelection = finetunes().setSelection;
    setSelection.mockRejectedValueOnce(new Error("IPC unavailable"));

    const { result } = await renderLoaded();

    act(() => {
      result.current.persistStrength(0.55);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(FINETUNE_SELECTION_STRENGTH_DEBOUNCE_MS);
    });

    expect(result.current.strengthSaveState).toBe("error");
    expect(result.current.error).toBe("IPC unavailable");
  });

  it("surfaces clear-selection failures without leaving stale selection", async () => {
    const clearSelection = finetunes().clearSelection;
    clearSelection.mockRejectedValueOnce(new Error("Auth required"));

    const { result } = await renderLoaded();

    await act(async () => {
      await result.current.clearSelectedProfile();
    });

    expect(result.current.selection?.finetuneId).toBe("ft_pending");
    expect(result.current.error).toBe("Auth required");
  });

  it("removes a polled pending profile on definitive 404 and clears selected profile", async () => {
    const get = finetunes().get;
    const clearSelection = finetunes().clearSelection;
    get.mockResolvedValue(
      createMusicFinetuneProviderFailureEnvelope("Not found.", { httpStatus: 404 }),
    );

    const { result } = await renderLoaded();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(FINETUNE_LIST_POLL_INTERVAL_MS);
    });

    expect(result.current.profiles).toEqual([]);
    expect(clearSelection).toHaveBeenCalledWith({
      expectedFinetuneId: "ft_pending",
    });
    expect(result.current.selection).toBeNull();
    expect(result.current.strength).toBe(1);
    expect(result.current.strengthSaveState).toBe("idle");
  });

  it("keeps polled pending profiles on transient provider failures", async () => {
    const get = finetunes().get;
    const clearSelection = finetunes().clearSelection;
    get.mockResolvedValue(
      createMusicFinetuneProviderFailureEnvelope("Rate limited.", { httpStatus: 429 }),
    );

    const { result } = await renderLoaded();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(FINETUNE_LIST_POLL_INTERVAL_MS);
    });

    expect(result.current.profiles).toHaveLength(1);
    expect(result.current.selection?.finetuneId).toBe("ft_pending");
    expect(clearSelection).not.toHaveBeenCalled();
  });

  it("preserves newer selection when deferred poll 404 compare-and-clear resolves after selectProfile", async () => {
    const get = finetunes().get;
    const clearSelection = finetunes().clearSelection;
    const setSelection = finetunes().setSelection;
    const list = finetunes().list;
    list.mockResolvedValue({
      finetunes: [
        profile({ id: "ft_pending" }),
        profile({
          id: "ft_b",
          name: "Profile B",
          primaryGenre: "rock",
          status: "completed",
        }),
      ],
      hasMore: false,
    });
    get.mockResolvedValue(
      createMusicFinetuneProviderFailureEnvelope("Not found.", { httpStatus: 404 }),
    );
    setSelection.mockImplementation(
      async (input: { finetuneId: string; strength: number }) => input,
    );

    let resolveCompareAndClear: (
      value: { finetuneId: string; strength: number } | null,
    ) => void = () => {};
    const compareAndClearGate = new Promise<{
      finetuneId: string;
      strength: number;
    } | null>((resolve) => {
      resolveCompareAndClear = resolve;
    });
    clearSelection.mockImplementation(
      async (request?: { expectedFinetuneId?: string }) => {
        if (request?.expectedFinetuneId === "ft_pending") {
          return compareAndClearGate;
        }
        return null;
      },
    );

    const { result } = await renderLoaded();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(FINETUNE_LIST_POLL_INTERVAL_MS);
    });

    await act(async () => {
      await result.current.selectProfile("ft_b", 0.9);
    });

    resolveCompareAndClear({ finetuneId: "ft_b", strength: 0.9 });
    await act(async () => {
      await Promise.resolve();
    });

    expect(clearSelection).toHaveBeenCalledWith({
      expectedFinetuneId: "ft_pending",
    });
    expect(result.current.selection).toEqual({
      finetuneId: "ft_b",
      strength: 0.9,
    });
    expect(result.current.strength).toBe(0.9);
  });
});

describe("useMusicFinetuneProfiles poll 404 debounce preservation", () => {
  const SHORT_POLL_MS = 250;

  beforeEach(async () => {
    vi.resetModules();
    vi.doMock("../../shared/music-finetune-constants", async (importOriginal) => {
      const actual = await importOriginal<
        typeof import("../../shared/music-finetune-constants")
      >();
      return {
        ...actual,
        FINETUNE_LIST_POLL_INTERVAL_MS: SHORT_POLL_MS,
      };
    });
    vi.useFakeTimers();
    installFinetunes(
      [
        profile({ id: "ft_pending" }),
        profile({
          id: "ft_selected",
          name: "Selected",
          primaryGenre: "rock",
          status: "completed",
        }),
      ],
      { finetuneId: "ft_selected", strength: 0.6 },
    );
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.doUnmock("../../shared/music-finetune-constants");
    vi.resetModules();
  });

  it("preserves pending debounced strength when unrelated pending profile polls 404", async () => {
    const { useMusicFinetuneProfiles } = await import("./useMusicFinetuneProfiles");
    const get = finetunes().get;
    const setSelection = finetunes().setSelection;
    const clearSelection = finetunes().clearSelection;
    get.mockResolvedValue(
      createMusicFinetuneProviderFailureEnvelope("Not found.", { httpStatus: 404 }),
    );

    const { result } = await renderLoaded(useMusicFinetuneProfiles);

    act(() => {
      result.current.persistStrength(0.55);
    });
    expect(result.current.strength).toBe(0.55);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(SHORT_POLL_MS);
    });

    expect(get).toHaveBeenCalledWith("ft_pending");
    expect(result.current.profiles.map((profile) => profile.id)).toEqual([
      "ft_selected",
    ]);
    expect(clearSelection).not.toHaveBeenCalled();
    expect(setSelection).not.toHaveBeenCalled();
    expect(result.current.selection).toEqual({
      finetuneId: "ft_selected",
      strength: 0.6,
    });
    expect(result.current.strength).toBe(0.55);
    expect(result.current.strengthSaveState).toBe("idle");

    await act(async () => {
      await vi.advanceTimersByTimeAsync(
        FINETUNE_SELECTION_STRENGTH_DEBOUNCE_MS - SHORT_POLL_MS,
      );
    });

    expect(setSelection).toHaveBeenCalledWith({
      finetuneId: "ft_selected",
      strength: 0.55,
    });
    expect(result.current.selection).toEqual({
      finetuneId: "ft_selected",
      strength: 0.55,
    });
    expect(result.current.strength).toBe(0.55);
  });
});
