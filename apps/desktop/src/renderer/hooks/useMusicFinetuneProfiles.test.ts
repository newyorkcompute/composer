// @vitest-environment jsdom
import { renderHook, act } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  FINETUNE_LIST_POLL_INTERVAL_MS,
  FINETUNE_SELECTION_STRENGTH_DEBOUNCE_MS,
  MUSIC_FINETUNE_FEATURE_UNAVAILABLE_MESSAGE,
} from "../../shared/music-finetune-constants";
import { createMusicFinetuneProviderFailureEnvelope } from "../../shared/music-finetune-schema";
import { useMusicFinetuneProfiles } from "./useMusicFinetuneProfiles";

describe("useMusicFinetuneProfiles", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    Object.assign(window, {
      composer: {
        music: {
          finetunes: {
            list: vi.fn(async () => ({
              finetunes: [
                {
                  id: "ft_pending",
                  name: "Pending",
                  primaryGenre: "ambient",
                  tags: [],
                  status: "pending",
                  visibility: "private",
                  createdBy: "self",
                },
              ],
              hasMore: false,
            })),
            get: vi.fn(),
            create: vi.fn(),
            update: vi.fn(),
            delete: vi.fn(),
            getSelection: vi.fn(async () => ({
              finetuneId: "ft_pending",
              strength: 0.8,
            })),
            setSelection: vi.fn(async (input: { finetuneId: string; strength: number }) => input),
            clearSelection: vi.fn(async () => null),
            cancel: vi.fn(),
          },
        },
      },
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("polls pending profiles without overlapping get calls", async () => {
    const get = window.composer.music.finetunes.get as ReturnType<typeof vi.fn>;
    get.mockImplementation(async (id: string) => ({
      id,
      name: "Pending",
      primaryGenre: "ambient",
      tags: [],
      status: "pending",
      visibility: "private",
      createdBy: "self",
    }));
    const list = window.composer.music.finetunes.list as ReturnType<typeof vi.fn>;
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
      return {
        id,
        name: "Pending",
        primaryGenre: "ambient",
        tags: [],
        status: "pending",
        visibility: "private",
        createdBy: "self",
      };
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
    const list = window.composer.music.finetunes.list as ReturnType<typeof vi.fn>;
    const get = window.composer.music.finetunes.get as ReturnType<typeof vi.fn>;
    list
      .mockResolvedValueOnce({
        finetunes: [
          {
            id: "ft_page_1",
            name: "Page one pending",
            primaryGenre: "ambient",
            tags: [],
            status: "pending",
            visibility: "private",
            createdBy: "self",
          },
        ],
        hasMore: true,
        nextCursor: "cursor-2",
      })
      .mockResolvedValueOnce({
        finetunes: [
          {
            id: "ft_page_2",
            name: "Page two in progress",
            primaryGenre: "rock",
            tags: [],
            status: "in_progress",
            visibility: "private",
            createdBy: "self",
          },
        ],
        hasMore: false,
      });
    get.mockImplementation(async (id: string) => ({
      id,
      name: id === "ft_page_1" ? "Page one pending" : "Page two in progress",
      primaryGenre: id === "ft_page_1" ? "ambient" : "rock",
      tags: [],
      status: id === "ft_page_1" ? "completed" : "in_progress",
      visibility: "private",
      createdBy: "self",
    }));

    const { result } = renderHook(() => useMusicFinetuneProfiles(true));
    await act(async () => {
      await Promise.resolve();
    });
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

  it("syncs strength from persisted selection on load", async () => {
    const { result } = renderHook(() => useMusicFinetuneProfiles(true));
    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current.selection).toEqual({
      finetuneId: "ft_pending",
      strength: 0.8,
    });
    expect(result.current.strength).toBe(0.8);
  });

  it("debounces strength persistence and uses displayed value", async () => {
    const setSelection = window.composer.music.finetunes.setSelection as ReturnType<typeof vi.fn>;
    const { result } = renderHook(() => useMusicFinetuneProfiles(true));
    await act(async () => {
      await Promise.resolve();
    });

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
    const list = window.composer.music.finetunes.list as ReturnType<typeof vi.fn>;
    list.mockResolvedValueOnce({
      finetunes: [{ id: "ft_1", name: "One", primaryGenre: "pop", tags: [], status: "completed", visibility: "private", createdBy: "self" }],
      hasMore: true,
      nextCursor: "cursor-2",
    });
    const { result } = renderHook(() => useMusicFinetuneProfiles(true));
    await act(async () => {
      await Promise.resolve();
    });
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
    const list = window.composer.music.finetunes.list as ReturnType<typeof vi.fn>;
    list.mockResolvedValue(
      createMusicFinetuneProviderFailureEnvelope("Forbidden", { httpStatus: 403 }),
    );
    const { result } = renderHook(() => useMusicFinetuneProfiles(true));
    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current.featureAvailability).toBe("unavailable");
    expect(result.current.featureUnavailableMessage).toBe(
      MUSIC_FINETUNE_FEATURE_UNAVAILABLE_MESSAGE,
    );
    expect(result.current.profiles).toEqual([]);
  });

  it("reloads selection after successful refresh", async () => {
    const getSelection = window.composer.music.finetunes.getSelection as ReturnType<typeof vi.fn>;
    getSelection.mockResolvedValue({
      finetuneId: "ft_pending",
      strength: 0.8,
    });
    const { result } = renderHook(() => useMusicFinetuneProfiles(true));
    await act(async () => {
      await Promise.resolve();
    });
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
    const setSelection = window.composer.music.finetunes.setSelection as ReturnType<
      typeof vi.fn
    >;
    const list = window.composer.music.finetunes.list as ReturnType<typeof vi.fn>;
    list.mockResolvedValue({
      finetunes: [
        {
          id: "ft_a",
          name: "Profile A",
          primaryGenre: "pop",
          tags: [],
          status: "completed",
          visibility: "private",
          createdBy: "self",
        },
        {
          id: "ft_b",
          name: "Profile B",
          primaryGenre: "rock",
          tags: [],
          status: "completed",
          visibility: "private",
          createdBy: "self",
        },
      ],
      hasMore: false,
    });
    const getSelection = window.composer.music.finetunes.getSelection as ReturnType<
      typeof vi.fn
    >;
    getSelection.mockResolvedValue({ finetuneId: "ft_a", strength: 0.8 });
    setSelection.mockImplementation(
      async (input: { finetuneId: string; strength: number }) => input,
    );

    const { result } = renderHook(() => useMusicFinetuneProfiles(true));
    await act(async () => {
      await Promise.resolve();
    });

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
    const setSelection = window.composer.music.finetunes.setSelection as ReturnType<
      typeof vi.fn
    >;
    const getSelection = window.composer.music.finetunes.getSelection as ReturnType<
      typeof vi.fn
    >;
    getSelection.mockResolvedValue({ finetuneId: "ft_pending", strength: 0.8 });

    const { result } = renderHook(() => useMusicFinetuneProfiles(true));
    await act(async () => {
      await Promise.resolve();
    });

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
    const setSelection = window.composer.music.finetunes.setSelection as ReturnType<
      typeof vi.fn
    >;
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

    const { result } = renderHook(() => useMusicFinetuneProfiles(true));
    await act(async () => {
      await Promise.resolve();
    });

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
    const setSelection = window.composer.music.finetunes.setSelection as ReturnType<
      typeof vi.fn
    >;
    setSelection.mockRejectedValueOnce(new Error("Disk write failed"));

    const { result } = renderHook(() => useMusicFinetuneProfiles(true));
    await act(async () => {
      await Promise.resolve();
    });

    await act(async () => {
      await result.current.selectProfile("ft_pending", 0.7);
    });

    expect(result.current.strengthSaveState).toBe("error");
    expect(result.current.error).toBe("Disk write failed");
  });

  it("clears saving state when debounced strength persistence throws", async () => {
    const setSelection = window.composer.music.finetunes.setSelection as ReturnType<
      typeof vi.fn
    >;
    setSelection.mockRejectedValueOnce(new Error("IPC unavailable"));

    const { result } = renderHook(() => useMusicFinetuneProfiles(true));
    await act(async () => {
      await Promise.resolve();
    });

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
    const clearSelection = window.composer.music.finetunes.clearSelection as ReturnType<
      typeof vi.fn
    >;
    clearSelection.mockRejectedValueOnce(new Error("Auth required"));

    const { result } = renderHook(() => useMusicFinetuneProfiles(true));
    await act(async () => {
      await Promise.resolve();
    });

    await act(async () => {
      await result.current.clearSelectedProfile();
    });

    expect(result.current.selection?.finetuneId).toBe("ft_pending");
    expect(result.current.error).toBe("Auth required");
  });

  it("removes a polled pending profile on definitive 404 without clearing unrelated selection", async () => {
    const list = window.composer.music.finetunes.list as ReturnType<typeof vi.fn>;
    const get = window.composer.music.finetunes.get as ReturnType<typeof vi.fn>;
    const getSelection = window.composer.music.finetunes.getSelection as ReturnType<
      typeof vi.fn
    >;
    const clearSelection = window.composer.music.finetunes.clearSelection as ReturnType<
      typeof vi.fn
    >;
    list.mockResolvedValue({
      finetunes: [
        {
          id: "ft_pending",
          name: "Pending",
          primaryGenre: "ambient",
          tags: [],
          status: "pending",
          visibility: "private",
          createdBy: "self",
        },
        {
          id: "ft_selected",
          name: "Selected",
          primaryGenre: "rock",
          tags: [],
          status: "completed",
          visibility: "private",
          createdBy: "self",
        },
      ],
      hasMore: false,
    });
    getSelection.mockResolvedValue({
      finetuneId: "ft_selected",
      strength: 0.6,
    });
    get.mockResolvedValue(
      createMusicFinetuneProviderFailureEnvelope("Not found.", { httpStatus: 404 }),
    );
    clearSelection.mockResolvedValue({
      finetuneId: "ft_selected",
      strength: 0.6,
    });

    const { result } = renderHook(() => useMusicFinetuneProfiles(true));
    await act(async () => {
      await Promise.resolve();
    });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(FINETUNE_LIST_POLL_INTERVAL_MS);
    });

    expect(get).toHaveBeenCalledWith("ft_pending");
    expect(result.current.profiles.map((profile) => profile.id)).toEqual([
      "ft_selected",
    ]);
    expect(clearSelection).not.toHaveBeenCalled();
    expect(result.current.selection).toEqual({
      finetuneId: "ft_selected",
      strength: 0.6,
    });
  });

  it("removes a polled pending profile on definitive 404 and clears selected profile", async () => {
    const get = window.composer.music.finetunes.get as ReturnType<typeof vi.fn>;
    const clearSelection = window.composer.music.finetunes.clearSelection as ReturnType<
      typeof vi.fn
    >;
    get.mockResolvedValue(
      createMusicFinetuneProviderFailureEnvelope("Not found.", { httpStatus: 404 }),
    );

    const { result } = renderHook(() => useMusicFinetuneProfiles(true));
    await act(async () => {
      await Promise.resolve();
    });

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
    const get = window.composer.music.finetunes.get as ReturnType<typeof vi.fn>;
    const clearSelection = window.composer.music.finetunes.clearSelection as ReturnType<
      typeof vi.fn
    >;
    get.mockResolvedValue(
      createMusicFinetuneProviderFailureEnvelope("Rate limited.", { httpStatus: 429 }),
    );

    const { result } = renderHook(() => useMusicFinetuneProfiles(true));
    await act(async () => {
      await Promise.resolve();
    });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(FINETUNE_LIST_POLL_INTERVAL_MS);
    });

    expect(result.current.profiles).toHaveLength(1);
    expect(result.current.selection?.finetuneId).toBe("ft_pending");
    expect(clearSelection).not.toHaveBeenCalled();
  });

  it("preserves newer selection when deferred poll 404 compare-and-clear resolves after selectProfile", async () => {
    const get = window.composer.music.finetunes.get as ReturnType<typeof vi.fn>;
    const clearSelection = window.composer.music.finetunes.clearSelection as ReturnType<
      typeof vi.fn
    >;
    const setSelection = window.composer.music.finetunes.setSelection as ReturnType<
      typeof vi.fn
    >;
    const list = window.composer.music.finetunes.list as ReturnType<typeof vi.fn>;
    list.mockResolvedValue({
      finetunes: [
        {
          id: "ft_pending",
          name: "Pending",
          primaryGenre: "ambient",
          tags: [],
          status: "pending",
          visibility: "private",
          createdBy: "self",
        },
        {
          id: "ft_b",
          name: "Profile B",
          primaryGenre: "rock",
          tags: [],
          status: "completed",
          visibility: "private",
          createdBy: "self",
        },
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

    const { result } = renderHook(() => useMusicFinetuneProfiles(true));
    await act(async () => {
      await Promise.resolve();
    });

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
    Object.assign(window, {
      composer: {
        music: {
          finetunes: {
            list: vi.fn(async () => ({
              finetunes: [
                {
                  id: "ft_pending",
                  name: "Pending",
                  primaryGenre: "ambient",
                  tags: [],
                  status: "pending",
                  visibility: "private",
                  createdBy: "self",
                },
                {
                  id: "ft_selected",
                  name: "Selected",
                  primaryGenre: "rock",
                  tags: [],
                  status: "completed",
                  visibility: "private",
                  createdBy: "self",
                },
              ],
              hasMore: false,
            })),
            get: vi.fn(),
            create: vi.fn(),
            update: vi.fn(),
            delete: vi.fn(),
            getSelection: vi.fn(async () => ({
              finetuneId: "ft_selected",
              strength: 0.6,
            })),
            setSelection: vi.fn(
              async (input: { finetuneId: string; strength: number }) => input,
            ),
            clearSelection: vi.fn(async () => null),
            cancel: vi.fn(),
          },
        },
      },
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.doUnmock("../../shared/music-finetune-constants");
    vi.resetModules();
  });

  it("preserves pending debounced strength when unrelated pending profile polls 404", async () => {
    const { useMusicFinetuneProfiles } = await import("./useMusicFinetuneProfiles");
    const get = window.composer.music.finetunes.get as ReturnType<typeof vi.fn>;
    const setSelection = window.composer.music.finetunes.setSelection as ReturnType<
      typeof vi.fn
    >;
    const clearSelection = window.composer.music.finetunes.clearSelection as ReturnType<
      typeof vi.fn
    >;
    get.mockResolvedValue(
      createMusicFinetuneProviderFailureEnvelope("Not found.", { httpStatus: 404 }),
    );

    const { result } = renderHook(() => useMusicFinetuneProfiles(true));
    await act(async () => {
      await Promise.resolve();
    });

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
