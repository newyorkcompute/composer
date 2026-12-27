// @vitest-environment jsdom
import "../../test/setup-react";
import { act, renderHook } from "@testing-library/react";
import { useLayoutEffect, useReducer, useRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createInitialStore, DEMO_PROJECT, projectReducer } from "@composer/song";
import type { SaveProjectResult } from "@composer/desktop/shared/ipc";
import {
  PROJECT_AUTOSAVE_DEBOUNCE_MS,
  scheduleDebouncedProjectAutosave,
  useProjectPersistence,
} from "./useProjectPersistence";

describe("scheduleDebouncedProjectAutosave", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("does not autosave before the debounce delay", () => {
    const onAutosave = vi.fn();
    scheduleDebouncedProjectAutosave(DEMO_PROJECT, onAutosave);

    vi.advanceTimersByTime(PROJECT_AUTOSAVE_DEBOUNCE_MS - 1);
    expect(onAutosave).not.toHaveBeenCalled();
  });

  it("autosaves committed project after the debounce delay", () => {
    const onAutosave = vi.fn();
    scheduleDebouncedProjectAutosave(DEMO_PROJECT, onAutosave);

    vi.advanceTimersByTime(PROJECT_AUTOSAVE_DEBOUNCE_MS);
    expect(onAutosave).toHaveBeenCalledOnce();
    expect(onAutosave).toHaveBeenCalledWith(DEMO_PROJECT);
  });

  it("cancels a pending autosave when cleanup runs before the delay", () => {
    const onAutosave = vi.fn();
    const cleanup = scheduleDebouncedProjectAutosave(DEMO_PROJECT, onAutosave);

    vi.advanceTimersByTime(PROJECT_AUTOSAVE_DEBOUNCE_MS - 1);
    cleanup();
    vi.advanceTimersByTime(PROJECT_AUTOSAVE_DEBOUNCE_MS);

    expect(onAutosave).not.toHaveBeenCalled();
  });

  it("reschedules when dirty content changes before the delay elapses", () => {
    const onAutosave = vi.fn();
    const firstProject = { ...DEMO_PROJECT, name: "First" };
    const secondProject = { ...DEMO_PROJECT, name: "Second" };

    const firstCleanup = scheduleDebouncedProjectAutosave(firstProject, onAutosave);
    vi.advanceTimersByTime(PROJECT_AUTOSAVE_DEBOUNCE_MS - 1);
    firstCleanup();

    scheduleDebouncedProjectAutosave(secondProject, onAutosave);
    vi.advanceTimersByTime(PROJECT_AUTOSAVE_DEBOUNCE_MS);

    expect(onAutosave).toHaveBeenCalledOnce();
    expect(onAutosave).toHaveBeenCalledWith(secondProject);
  });
});

function renderPersistence(projects: Partial<typeof window.composer.projects>) {
  window.composer = {
    projects: { setDirty: vi.fn().mockResolvedValue(undefined), autosave: vi.fn(), ...projects },
    app: { onSaveBeforeClose: () => () => undefined },
  } as unknown as typeof window.composer;
  return renderHook(() => {
    const [store, dispatch] = useReducer(projectReducer, DEMO_PROJECT, createInitialStore);
    const storeRef = useRef(store);
    useLayoutEffect(() => {
      storeRef.current = store;
    });
    return {
      dispatch,
      ...useProjectPersistence({ store, storeRef, projectGeneration: 1, dispatch }),
    };
  });
}

describe("useProjectPersistence", () => {
  it("says why changes could not be autosaved, until they are", async () => {
    vi.useFakeTimers();
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const autosave = vi
      .fn()
      .mockRejectedValueOnce(
        new Error("Error invoking remote method 'project:autosave': Error: The disk is full."),
      )
      .mockResolvedValue(undefined);
    const { result } = renderPersistence({ autosave });
    const changeTempo = (tempo: number) =>
      act(async () => {
        result.current.dispatch({ type: "SET_TEMPO", tempo });
      });
    const wait = () => act(() => vi.advanceTimersByTimeAsync(PROJECT_AUTOSAVE_DEBOUNCE_MS));

    await changeTempo(100);
    await wait();
    expect(result.current.autosaveError).toBe("The disk is full.");

    await changeTempo(101);
    await wait();
    expect(result.current.autosaveError).toBeNull();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("keeps an edit made during a save as unsaved", async () => {
    let finishSave: (result: { saved: true; name: string }) => void = () => undefined;
    const save = vi.fn(
      () => new Promise<SaveProjectResult>((resolve) => { finishSave = resolve; }),
    );
    const { result } = renderPersistence({ save });
    act(() => result.current.dispatch({ type: "SET_TEMPO", tempo: 100 }));

    let saving: Promise<boolean> | undefined;
    act(() => { saving = result.current.saveProject(); });
    act(() => result.current.dispatch({ type: "SET_TEMPO", tempo: 111 }));
    await act(async () => {
      finishSave({ saved: true, name: DEMO_PROJECT.name });
      await saving;
    });
    expect(result.current.isContentDirty).toBe(true);

    act(() => { saving = result.current.saveProject(); });
    await act(async () => {
      finishSave({ saved: true, name: DEMO_PROJECT.name });
      await saving;
    });
    expect(result.current.isContentDirty).toBe(false);
  });
});
