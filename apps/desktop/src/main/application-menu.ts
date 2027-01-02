import { app, Menu } from "electron";

import type { MenuCommand } from "../shared/ipc";
import { IPC_CHANNELS } from "../shared/ipc";
import { setInterfaceSize, stepInterfaceSize } from "./interface-size";
import { openRecentProject } from "./open-recent-project";
import type { ProjectWindow } from "./project-window";
import type { ProjectWindows } from "./project-windows";
import type { RecentProjects } from "./recent-projects";
import { restoreVersion } from "./restore-version";

const VERSION_DATE = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium",
  timeStyle: "medium",
});

interface ApplicationMenuDeps {
  windows: Pick<ProjectWindows, "current">;
  recentProjects: Pick<RecentProjects, "list">;
  openWindow: () => void;
  /** Left out where Composer can't update itself. */
  checkForUpdates?: () => void;
}

/** The menu is one for all windows. It shows, and acts on, the one that was used last. */
export class ApplicationMenu {
  private latestRebuild = 0;

  constructor(private readonly deps: ApplicationMenuDeps) {}

  syncHistory(): void {
    const { state } = this.deps.windows.current ?? {};
    const menu = Menu.getApplicationMenu();
    for (const [id, isEnabled] of [
      ["edit-undo", state?.menuCanUndo],
      ["edit-redo", state?.menuCanRedo],
      ["edit-redo-alt", state?.menuCanRedo],
    ] as const) {
      const item = menu?.getMenuItemById(id);
      if (item) item.enabled = isEnabled ?? false;
    }
  }

  readonly rebuild = async (): Promise<void> => {
    const rebuild = ++this.latestRebuild;
    const { windows, recentProjects } = this.deps;
    const [recent, versions] = await Promise.all([
      recentProjects.list(),
      this.listVersions(),
    ]);
    // Another window can come to the front meanwhile, and its versions must stay.
    if (rebuild !== this.latestRebuild) return;
    const template = this.template(windows.current, recent, versions);
    Menu.setApplicationMenu(Menu.buildFromTemplate(template));
  };

  /** None when their folder can't be read. The song is fine, and what asked for the menu has to go on. */
  private async listVersions() {
    try {
      return (await this.deps.windows.current?.services.projectService.listVersions()) ?? [];
    } catch (error) {
      console.error("Could not list the older versions:", error);
      return [];
    }
  }

  private template(
    current: ProjectWindow | null,
    recent: Awaited<ReturnType<RecentProjects["list"]>>,
    versions: Awaited<ReturnType<ProjectWindow["services"]["projectService"]["listVersions"]>>,
  ): Electron.MenuItemConstructorOptions[] {
    const { windows, openWindow, checkForUpdates } = this.deps;
    const { rebuild } = this;
    const send = (command: MenuCommand) => windows.current?.send(IPC_CHANNELS.menuCommand, command);
    const zoom = (change: (window: ProjectWindow) => void) => windows.current && change(windows.current);
    const goBackToVersion = async (fileName: string) => {
      // This menu can still show for a moment after another window came to the front.
      if (!current || current.isClosed || current !== windows.current) return;
      await restoreVersion(current, fileName);
      // Going back can keep another version.
      await rebuild();
    };
    return [
      ...(process.platform === "darwin"
        ? [
            {
              label: app.name,
              submenu: [
                { role: "about" as const },
                ...(checkForUpdates
                  ? [
                      {
                        label: "Check for Updates…",
                        click: checkForUpdates,
                      },
                    ]
                  : []),
                { type: "separator" as const },
                {
                  label: "Settings…",
                  accelerator: "CmdOrCtrl+,",
                  click: () => send("settings"),
                },
                { type: "separator" as const },
                { role: "hide" as const },
                { role: "hideOthers" as const },
                { role: "unhide" as const },
                { type: "separator" as const },
                { role: "quit" as const },
              ],
            },
          ]
        : []),
      {
        label: "File",
        submenu: [
          {
            label: "New Project",
            accelerator: "CmdOrCtrl+N",
            click: () => send("new"),
          },
          {
            label: "New Window",
            accelerator: "CmdOrCtrl+Shift+N",
            click: openWindow,
          },
          {
            label: "Open…",
            accelerator: "CmdOrCtrl+O",
            click: () => send("open"),
          },
          {
            label: "Open Recent",
            submenu:
              recent.length > 0
                ? recent.map((item) => ({
                    label: item.name,
                    click: async () => {
                      const { current } = windows;
                      if (current && (await openRecentProject(current, item.filePath))) await rebuild();
                    },
                  }))
                : [{ label: "No Recent Projects", enabled: false }],
          },
          { type: "separator" },
          // Elsewhere it is in the Window menu.
          ...(process.platform === "darwin" ? [{ role: "close" as const }] : []),
          {
            label: "Save",
            accelerator: "CmdOrCtrl+S",
            click: () => send("save"),
          },
          {
            label: "Save As…",
            accelerator: "CmdOrCtrl+Shift+S",
            click: () => send("saveAs"),
          },
          {
            label: "Go Back to Version",
            submenu:
              versions.length > 0
                ? versions.map(({ fileName, mtimeMs }) => ({
                    label: VERSION_DATE.format(mtimeMs),
                    click: () => void goBackToVersion(fileName),
                  }))
                : [{ label: "No Older Versions", enabled: false }],
          },
          ...(process.platform === "darwin"
            ? []
            : [
                { type: "separator" as const },
                {
                  label: "Settings…",
                  accelerator: "CmdOrCtrl+," as const,
                  click: () => send("settings"),
                },
                { type: "separator" as const },
                { role: "quit" as const },
              ]),
        ],
      },
      {
        label: "Edit",
        submenu: [
          {
            id: "edit-undo",
            label: "Undo",
            accelerator: "CmdOrCtrl+Z",
            enabled: current?.state.menuCanUndo ?? false,
            click: () => send("undo"),
          },
          {
            id: "edit-redo",
            label: "Redo",
            accelerator:
              process.platform === "win32" ? "Ctrl+Y" : "CmdOrCtrl+Shift+Z",
            enabled: current?.state.menuCanRedo ?? false,
            click: () => send("redo"),
          },
          ...(process.platform === "win32"
            ? [
                {
                  id: "edit-redo-alt",
                  label: "Redo",
                  accelerator: "Ctrl+Shift+Z" as const,
                  enabled: current?.state.menuCanRedo ?? false,
                  visible: false,
                  click: () => send("redo"),
                },
              ]
            : []),
          { type: "separator" as const },
          { role: "cut" as const },
          { role: "copy" as const },
          { role: "paste" as const },
          { role: "selectAll" as const },
        ],
      },
      {
        label: "View",
        submenu: [
          // A reload drops unsaved changes, so it is only for development.
          ...(app.isPackaged ? [] : [{ role: "reload" as const }]),
          { role: "toggleDevTools" },
          { type: "separator" },
          {
            label: "Actual Size",
            accelerator: "CmdOrCtrl+0",
            click: () => zoom(({ webContents }) => setInterfaceSize(webContents, 100)),
          },
          {
            label: "Zoom In",
            accelerator: "CmdOrCtrl+Plus",
            click: () => zoom(({ webContents }) => stepInterfaceSize(webContents, 1)),
          },
          {
            label: "Zoom Out",
            accelerator: "CmdOrCtrl+-",
            click: () => zoom(({ webContents }) => stepInterfaceSize(webContents, -1)),
          },
          { type: "separator" },
          { role: "togglefullscreen" },
        ],
      },
      { role: "windowMenu" },
      {
        role: "help",
        submenu: [
          {
            label: "Keyboard Shortcuts",
            accelerator: "CmdOrCtrl+/",
            click: () => send("shortcuts"),
          },
          {
            label: "Welcome to Composer",
            click: () => send("welcome"),
          },
          {
            label: "What’s New in Composer",
            click: () => send("whatsNew"),
          },
          {
            label: "Send Feedback…",
            click: () => send("feedback"),
          },
        ],
      },
    ];
  }
}
