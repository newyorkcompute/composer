// @vitest-environment jsdom
import "../../test/setup-react";
import { act, renderHook } from "@testing-library/react";
import { useLayoutEffect, useReducer, useRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createInitialStore, DEMO_PROJECT, projectReducer } from "@composer/song";
import type { SaveProjectResult } from "@composer/desktop/shared/ipc";
import { setChatSave } from "@/lib/agent/chat-save";
import {
  PROJECT_AUTOSAVE_DEBOUNCE_MS,
  PROJECT_AUTOSAVE_MAX_WAIT_MS,
  useProjectPersistence,
} from "./useProjectPersistence";

function renderPersistence(projects: Partial<typeof window.composer.projects>) {
  window.composer = {
    projects: { setDirty: vi.fn().mockResolvedValue(undefined), autosave: vi.fn().mockResolvedValue({ isInProject: false }), ...projects },
    app: {
      onSaveBeforeClose: () => () => undefined,
      onAutosaveRequested: () => () => undefined,
    },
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

describe("autosave", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  function renderAutosave(
    autosave = vi.fn().mockResolvedValue({ isInProject: true }),
    confirmDiscard = vi.fn().mockResolvedValue(false),
  ) {
    const { result } = renderPersistence({
      autosave,
      confirmDiscard,
      save: vi.fn().mockResolvedValue({ saved: true, name: DEMO_PROJECT.name }),
    });
    return {
      result,
      autosave,
      confirmDiscard,
      changeTempo: (tempo: number) =>
        act(async () => result.current.dispatch({ type: "SET_TEMPO", tempo })),
      wait: (ms = PROJECT_AUTOSAVE_DEBOUNCE_MS) =>
        act(() => vi.advanceTimersByTimeAsync(ms)),
    };
  }

  it("saves the latest changes once they stop, and leaves nothing unsaved", async () => {
    const { result, autosave, changeTempo, wait } = renderAutosave();

    await changeTempo(100);
    await wait(PROJECT_AUTOSAVE_DEBOUNCE_MS - 1);
    await changeTempo(101);
    await wait(PROJECT_AUTOSAVE_DEBOUNCE_MS - 1);
    expect(autosave).not.toHaveBeenCalled();
    expect(result.current.needsSaving).toBe(false);

    await wait(1);
    expect(autosave).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ tempo: 101 }),
      1,
    );
    expect(result.current.isContentDirty).toBe(false);
  });

  it("saves changes that never stop", async () => {
    const { autosave, changeTempo, wait } = renderAutosave();

    for (let elapsed = 0; elapsed <= PROJECT_AUTOSAVE_MAX_WAIT_MS; elapsed += 1000) {
      await changeTempo(100 + elapsed / 1000);
      await wait(1000);
    }

    expect(autosave).toHaveBeenCalledOnce();
  });

  it("asks for a song without a project to be saved", async () => {
    const { result, changeTempo, wait } = renderAutosave(
      vi.fn().mockResolvedValue({ isInProject: false }),
    );

    await changeTempo(100);
    expect(result.current.isStored).toBe(false);
    await wait();

    // In a recovery copy.
    expect(result.current.isStored).toBe(true);
    expect(result.current.needsSaving).toBe(true);
    expect(result.current.isContentDirty).toBe(true);

    await act(() => result.current.saveProject());
    await changeTempo(101);
    expect(result.current.isStored).toBe(false);
    expect(result.current.isContentDirty).toBe(true);
    expect(result.current.needsSaving).toBe(false);
  });

  it("says why changes could not be saved, until they are", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { result, changeTempo, wait } = renderAutosave(
      vi
        .fn()
        .mockRejectedValueOnce(
          new Error("Error invoking remote method 'project:autosave': Error: The disk is full."),
        )
        .mockResolvedValue({ isInProject: true }),
    );

    await changeTempo(100);
    await wait();
    expect(result.current.autosaveError).toBe("The disk is full.");
    expect(result.current.isStored).toBe(false);

    await changeTempo(101);
    await wait();
    expect(result.current.autosaveError).toBeNull();
  });

  it("saves the chat after the song, before another song opens", async () => {
    const steps: string[] = [];
    const { result, changeTempo } = renderAutosave(
      vi.fn(async () => {
        steps.push("song");
        return { isInProject: true };
      }),
    );
    const takeBack = setChatSave(async (isSongStored) => {
      await Promise.resolve();
      steps.push(`chat, song stored: ${isSongStored}`);
    });

    await changeTempo(100);
    await act(() => result.current.confirmReplacement());
    expect(steps).toEqual(["song", "chat, song stored: true"]);

    // Nothing to save in the song, but the chat may have an answer that isn't saved.
    await act(() => result.current.confirmReplacement());
    expect(steps).toHaveLength(3);
    takeBack();
  });

  it("asks before another song only if the changes are not in a project", async () => {
    for (const isInProject of [true, false]) {
      const { result, confirmDiscard, changeTempo } = renderAutosave(
        vi.fn().mockResolvedValue({ isInProject }),
      );
      await changeTempo(100);

      let canReplace: boolean | undefined;
      await act(async () => {
        canReplace = await result.current.confirmReplacement();
      });

      expect(canReplace).toBe(isInProject);
      expect(confirmDiscard).toHaveBeenCalledTimes(isInProject ? 0 : 1);
    }
  });
});

describe("useProjectPersistence", () => {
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
