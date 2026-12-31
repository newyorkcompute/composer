// @vitest-environment jsdom
import "../../test/setup-react";
import { act, renderHook, waitFor } from "@testing-library/react";
import { DEFAULT_PROJECT_VIEW_STATE } from "@composer/desktop/shared/project-view-state";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { OpenProjectResult } from "../../shared/ipc";
import { DEMO_PROJECT, EMPTY_PROJECT } from "@composer/song";
import {
  ProjectStoreProvider,
  useProjectStore,
  useProjectStoreMeta,
} from "./useProjectStore";
import { mockComposerApi } from "../../test/composer-api";

const engine = vi.hoisted(() => ({ stop: vi.fn() }));
vi.mock("@/lib/audio/audio-engine", () => ({ audioEngine: engine }));

function wrapper({ children }: { children: ReactNode }) {
  return <ProjectStoreProvider>{children}</ProjectStoreProvider>;
}

describe("useProjectStore", () => {
  beforeEach(() => {
    window.composer = mockComposerApi();
  });

  it("restores each project's sidebar and Snap and saves changes without marking an edit", async () => {
    let openFromMenu: ((opened: OpenProjectResult) => void) | undefined;
    window.composer.app.onProjectOpened = (listener) => {
      openFromMenu = listener;
      return () => undefined;
    };
    const { result } = renderHook(
      () => ({ ...useProjectStore(), ...useProjectStoreMeta() }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.projectSessionReady).toBe(true));
    expect(result.current.viewState.browserOpen).toBe(true);

    act(() =>
      openFromMenu?.({
        project: DEMO_PROJECT,
        projectGeneration: 4,
        viewState: { browserOpen: false, snapMode: "1/8" },
      }),
    );
    expect(result.current.viewState.browserOpen).toBe(false);

    act(() => result.current.updateViewState({ browserOpen: true }));

    expect(result.current.viewState.browserOpen).toBe(true);
    expect(window.composer.projects.setViewState).toHaveBeenCalledExactlyOnceWith(
      { browserOpen: true, snapMode: "1/8" },
      4,
    );
    expect(result.current.isDirty).toBe(false);
    expect(result.current.canUndo).toBe(false);
  });

  it("stops the song that plays when another one replaces it, even with the same id", async () => {
    const session = { projectGeneration: 5, viewState: DEFAULT_PROJECT_VIEW_STATE };
    vi.mocked(window.composer.projects.open).mockResolvedValue({ ...session, project: EMPTY_PROJECT });
    vi.mocked(window.composer.projects.startNew).mockResolvedValue(session);
    const { result } = renderHook(() => useProjectStore(), { wrapper });
    engine.stop.mockClear();

    await act(() => result.current.openProject());
    expect(engine.stop).toHaveBeenCalledTimes(1);
    await act(() => result.current.newProject());
    expect(engine.stop).toHaveBeenCalledTimes(2);
  });

  /** Calls what the page registered for something that Electron's main process sends. */
  const fromMain = <Name extends keyof Window["composer"]["app"]>(name: Name) =>
    vi.mocked(window.composer.app[name] as (listener: (...args: unknown[]) => void) => void).mock.lastCall![0];

  it("undoes and redoes the song from the Edit menu, and leaves it alone while someone types", async () => {
    const typed = vi.fn();
    document.execCommand = typed;
    const { result } = renderHook(() => useProjectStore(), { wrapper });
    const before = result.current.project.tempo;
    act(() => result.current.dispatch({ type: "SET_TEMPO", tempo: before + 8 }));

    act(() => fromMain("onMenuCommand")("undo"));
    expect(result.current.project.tempo).toBe(before);
    act(() => fromMain("onMenuCommand")("redo"));
    expect(result.current.project.tempo).toBe(before + 8);

    const field = document.body.appendChild(document.createElement("input"));
    act(() => field.focus());
    act(() => fromMain("onMenuCommand")("undo"));
    expect(typed).toHaveBeenCalledExactlyOnceWith("undo");
    expect(result.current.project.tempo).toBe(before + 8);
    field.remove();
    Reflect.deleteProperty(document, "execCommand");
  });

  it("puts an older version in as an edit that Undo takes back, but not into another song", async () => {
    const { result } = renderHook(() => ({ ...useProjectStore(), ...useProjectStoreMeta() }), { wrapper });
    await waitFor(() => expect(result.current.projectSessionReady).toBe(true));
    const { tempo } = result.current.project;
    const project = { ...DEMO_PROJECT, tempo: 77 };

    act(() => fromMain("onVersionRestored")({ project, projectGeneration: 2 }));
    expect(result.current.project.tempo).toBe(tempo);
    act(() => fromMain("onVersionRestored")({ project, projectGeneration: 1 }));
    expect(result.current.project.tempo).toBe(77);
    expect(result.current.isDirty).toBe(true);
    act(() => result.current.dispatch({ type: "UNDO" }));
    expect(result.current.project.tempo).toBe(tempo);
  });

  it.each(["newProject", "openProject", "openLastProject"] as const)(
    "%s keeps the song when someone would rather save it first",
    async (replace) => {
      vi.mocked(window.composer.projects.confirmDiscard).mockResolvedValue(false);
      const { result } = renderHook(() => ({ ...useProjectStore(), ...useProjectStoreMeta() }), { wrapper });
      await waitFor(() => expect(result.current.projectSessionReady).toBe(true));
      act(() => result.current.dispatch({ type: "SET_TEMPO", tempo: 77 }));

      await act(() => result.current[replace]());
      expect(window.composer.projects.confirmDiscard).toHaveBeenCalledOnce();
      for (const open of ["startNew", "open", "openLast"] as const) {
        expect(window.composer.projects[open]).not.toHaveBeenCalled();
      }
      expect(result.current.project.tempo).toBe(77);
      expect(result.current.canUndo).toBe(true);
    },
  );

  it("subscribes to content updates when dispatch changes tempo", async () => {
    const { result } = renderHook(() => useProjectStore(), { wrapper });

    await waitFor(() => {
      expect(result.current.projectGeneration).toBeGreaterThan(0);
    });

    const before = result.current.project.tempo;

    act(() => {
      result.current.dispatch({ type: "SET_TEMPO", tempo: before + 8 });
    });

    expect(result.current.project.tempo).toBe(before + 8);
  });
});
