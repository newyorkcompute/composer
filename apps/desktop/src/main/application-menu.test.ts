import type { MenuItem, MenuItemConstructorOptions } from "electron";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { IPC_CHANNELS } from "../shared/ipc";
import { fakeProjectWindow } from "../test/ipc-handlers";
import { ApplicationMenu } from "./application-menu";
import type { ProjectWindow, ProjectWindowState } from "./project-window";

const menu = vi.hoisted(() => ({ shown: [] as MenuItemConstructorOptions[] }));

vi.mock("electron", () => ({
  app: { name: "Composer", isPackaged: true },
  Menu: {
    buildFromTemplate: (template: MenuItemConstructorOptions[]) => template,
    setApplicationMenu: (template: MenuItemConstructorOptions[]) => {
      menu.shown = template;
    },
    getApplicationMenu: () => ({
      getMenuItemById: (wanted: string) => menuItems().find(({ id }) => id === wanted) ?? null,
    }),
  },
}));

const inside = ({ submenu }: MenuItemConstructorOptions) =>
  (submenu ?? []) as MenuItemConstructorOptions[];
const menuItems = () => menu.shown.flatMap(inside);

function item(label: string): MenuItemConstructorOptions {
  const found = menuItems().find((entry) => entry.label === label);
  if (!found) throw new Error(`The menu has no ${label}`);
  return found;
}

const click = (entry: MenuItemConstructorOptions) =>
  entry.click?.({} as MenuItem, undefined, {} as never) as unknown;

const SONG = { name: "Night Drive", filePath: "/songs/Night Drive/project.composer", openedAt: "" };
const VERSION = { fileName: "project-1.composer", filePath: "", mtimeMs: Date.UTC(2026, 0, 2), size: 1 };

const listVersions = vi.fn();
const readVersion = vi.fn();

function songWindow(state: Partial<ProjectWindowState> = {}) {
  return fakeProjectWindow(
    { projectService: { listVersions, readVersion, getGeneration: () => ({ projectGeneration: 3 }) } },
    { state },
  );
}

function menuFor(current: ProjectWindow | null) {
  const windows = { current };
  const recentProjects = { list: async () => [SONG] };
  return { windows, menu: new ApplicationMenu({ windows, recentProjects, openWindow: vi.fn() }) };
}

beforeEach(() => {
  menu.shown = [];
  listVersions.mockReset().mockResolvedValue([VERSION]);
  readVersion.mockReset().mockResolvedValue({ id: "older" });
});

describe("the menu", () => {
  it("can undo only what the window in front can", async () => {
    const { window } = songWindow({ menuCanUndo: true });
    const { menu: appMenu } = menuFor(window);
    await appMenu.rebuild();
    expect([item("Undo").enabled, item("Redo").enabled]).toEqual([true, false]);

    window.state.menuCanUndo = false;
    window.state.menuCanRedo = true;
    appMenu.syncHistory();
    expect([item("Undo").enabled, item("Redo").enabled]).toEqual([false, true]);
  });

  it.each([
    ["Save", "save"],
    ["Save As…", "saveAs"],
    ["Undo", "undo"],
    ["Redo", "redo"],
  ])("sends %s to the window in front", async (label, command) => {
    const [first, second] = [songWindow(), songWindow()];
    const { windows, menu: appMenu } = menuFor(first.window);
    await appMenu.rebuild();
    windows.current = second.window;
    click(item(label));
    expect(second.send).toHaveBeenCalledExactlyOnceWith(IPC_CHANNELS.menuCommand, command);
    expect(first.send).not.toHaveBeenCalled();
  });

  it("goes back to an older version, but never in another window's song", async () => {
    const [first, second] = [songWindow(), songWindow()];
    const { windows, menu: appMenu } = menuFor(first.window);
    await appMenu.rebuild();
    const [version] = inside(item("Go Back to Version"));

    windows.current = second.window;
    click(version);
    expect(readVersion).not.toHaveBeenCalled();

    windows.current = first.window;
    click(version);
    await vi.waitFor(() =>
      expect(first.send).toHaveBeenCalledExactlyOnceWith(IPC_CHANNELS.versionRestored, {
        project: { id: "older" },
        projectGeneration: 3,
      }),
    );
    expect(readVersion).toHaveBeenCalledExactlyOnceWith(VERSION.fileName);
    expect(second.send).not.toHaveBeenCalled();
  });

  it("is there without older versions when their folder can't be read", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    listVersions.mockRejectedValue(new Error("EACCES: permission denied"));
    await menuFor(songWindow().window).menu.rebuild();
    expect(inside(item("Go Back to Version"))).toEqual([{ label: "No Older Versions", enabled: false }]);
    expect(inside(item("Open Recent"))).toMatchObject([{ label: "Night Drive" }]);
    logged.mockRestore();
  });

  it("keeps the versions of the window that came to the front last", async () => {
    let answerFirst: (versions: object[]) => void = () => undefined;
    listVersions.mockReturnValueOnce(new Promise((resolve) => (answerFirst = resolve)));
    listVersions.mockResolvedValueOnce([]);
    const { menu: appMenu } = menuFor(songWindow().window);
    const slow = appMenu.rebuild();
    await appMenu.rebuild();
    answerFirst([VERSION]);
    await slow;
    expect(inside(item("Go Back to Version"))).toEqual([{ label: "No Older Versions", enabled: false }]);
  });
});
