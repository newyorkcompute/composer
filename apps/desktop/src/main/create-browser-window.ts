import path from "node:path";
import { pathToFileURL } from "node:url";
import { app, BrowserWindow, screen } from "electron";

import { appMetadata } from "../app-metadata";
import { pageQuery } from "../shared/asset-host";

const DEFAULT_SIZE = { width: 1280, height: 800 };
/** How far a new window sits below and right of the one it was opened from. */
const CASCADE_PX = 28;

function isDisposedFrameError(error: unknown): boolean {
  return (
    error instanceof Error &&
    error.message.includes("Render frame was disposed")
  );
}

async function lockVisualZoom(window: BrowserWindow | null): Promise<void> {
  if (!window || window.isDestroyed()) return;
  try {
    await window.webContents.setVisualZoomLevelLimits(1, 1);
  } catch (error) {
    if (window.isDestroyed() || isDisposedFrameError(error)) return;
    console.error(error);
  }
}

function sameDocumentUrl(left: string, right: string): boolean {
  try {
    const a = new URL(left);
    const b = new URL(right);
    const pathA = a.pathname.replace(/\/$/, "") || "/";
    const pathB = b.pathname.replace(/\/$/, "") || "/";
    return a.origin === b.origin && pathA === pathB && a.search === b.search;
  } catch {
    return left === right;
  }
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function rendererChildCount(window: BrowserWindow): Promise<number> {
  try {
    const count = await window.webContents.executeJavaScript(
      `document.getElementById("root")?.childElementCount ?? 0`,
    );
    return typeof count === "number" ? count : 0;
  } catch (error) {
    if (!isDisposedFrameError(error)) console.error(error);
    return 0;
  }
}

// Vite can finish the HTML load before the renderer module runs, which leaves
// a white window. Reload a couple of times in dev, then show whatever landed.
async function revealDevRenderer(window: BrowserWindow): Promise<void> {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    if (window.isDestroyed()) return;
    await wait(400);
    if (window.isDestroyed()) return;
    if ((await rendererChildCount(window)) > 0) {
      window.show();
      return;
    }
    if (attempt === 2) {
      window.show();
      return;
    }
    const loaded = new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, 5000);
      window.webContents.once("did-finish-load", () => {
        clearTimeout(timer);
        resolve();
      });
    });
    window.webContents.reload();
    await loaded;
  }
}

/**
 * Twice the distance from the window's top edge to the middle of the renderer's
 * top bar, which puts the macOS window buttons level with the controls in it.
 * The bar's left padding in globals.css is a share of this height.
 */
const MAC_WINDOW_CONTROLS_HEIGHT = 42;

/**
 * Puts the same space left of the macOS window buttons as above and below them.
 * Setting x turns off Electron's own centering, so y has to center them again.
 * Their frames are 14 px high since macOS 26 and were 16 px before.
 */
function macWindowControlsPosition(): Electron.Point {
  const buttonHeight = Number.parseInt(process.getSystemVersion(), 10) >= 26 ? 14 : 16;
  return { x: 14, y: (MAC_WINDOW_CONTROLS_HEIGHT - buttonHeight) / 2 };
}

/** Next to the window in front, and not exactly over it. Without one, Electron centers the window. */
function windowBounds(front: BrowserWindow | null): Electron.BrowserWindowConstructorOptions {
  if (!front || front.isFullScreen() || front.isMaximized()) return DEFAULT_SIZE;
  const { x, y, width, height } = front.getBounds();
  const { workArea } = screen.getDisplayMatching({ x, y, width, height });
  const isPastEdge =
    x + CASCADE_PX + width > workArea.x + workArea.width ||
    y + CASCADE_PX + height > workArea.y + workArea.height;
  // Starts over from the corner, as other apps do.
  const [left, top] = isPastEdge ? [workArea.x, workArea.y] : [x + CASCADE_PX, y + CASCADE_PX];
  return { x: left, y: top, width, height };
}

/** Makes the window without its page, so that everything the page asks for can be set up first. */
export function createBrowserWindow(front: BrowserWindow | null): BrowserWindow {
  const window = new BrowserWindow({
    ...windowBounds(front),
    minWidth: 960,
    minHeight: 600,
    title: appMetadata.productName,
    show: false,
    // On macOS the renderer's top bar is also the title bar.
    ...(process.platform === "darwin" && {
      titleBarStyle: "hidden",
      titleBarOverlay: { height: MAC_WINDOW_CONTROLS_HEIGHT },
      trafficLightPosition: macWindowControlsPosition(),
    }),
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
    },
  });

  window.once("ready-to-show", () => {
    if (!MAIN_WINDOW_VITE_DEV_SERVER_URL) window.show();
  });
  window.webContents.on("did-finish-load", () => {
    void lockVisualZoom(window);
  });
  window.webContents.once("did-finish-load", () => {
    if (MAIN_WINDOW_VITE_DEV_SERVER_URL) {
      void revealDevRenderer(window);
    }
  });
  window.webContents.on(
    "did-fail-load",
    (_event, errorCode, errorDescription, _validatedURL, isMainFrame) => {
      // -3 is ERR_ABORTED, which fires when will-navigate cancels a load.
      if (!isMainFrame || errorCode === -3) return;
      console.error(
        `Composer window failed to load (${errorCode}): ${errorDescription}`,
      );
      if (!window.isDestroyed()) window.show();
    },
  );
  window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  return window;
}

/** Loads the editor, and lets the window go nowhere else. */
export function loadEditor(window: BrowserWindow, windowNumber: number): void {
  if (window.isDestroyed()) return;
  const url = MAIN_WINDOW_VITE_DEV_SERVER_URL
    ? new URL(MAIN_WINDOW_VITE_DEV_SERVER_URL)
    : pathToFileURL(path.join(__dirname, `../renderer/${MAIN_WINDOW_VITE_NAME}/index.html`));
  url.search = new URLSearchParams(pageQuery(windowNumber)).toString();
  window.webContents.on("will-navigate", (event, target) => {
    if (!sameDocumentUrl(target, url.toString())) event.preventDefault();
  });
  // createBrowserWindow reports a failed load.
  void window.loadURL(url.toString());
  if (!app.isPackaged) window.webContents.openDevTools({ mode: "detach" });
}
