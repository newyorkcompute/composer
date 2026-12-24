import type { BrowserWindow, WebContents } from "electron";
import { session } from "electron";

/**
 * The microphone, MIDI keyboards, and copying text. Electron asks for `midiSysex` even
 * for plain MIDI. Reading the clipboard is a permission of its own, which stays off.
 */
const ALLOWED_PERMISSIONS: ReadonlySet<string> = new Set([
  "media",
  "midi",
  "midiSysex",
  "clipboard-sanitized-write",
]);

/** Let the app's own window, and nothing else, use what it records from and copy text. */
export function configureMediaPermissions(mainWindow: BrowserWindow): void {
  const trustedWebContentsId = mainWindow.webContents.id;
  const isAllowed = (webContents: WebContents | null, permission: string) =>
    webContents?.id === trustedWebContentsId && ALLOWED_PERMISSIONS.has(permission);

  session.defaultSession.setPermissionRequestHandler(
    (webContents, permission, callback) => callback(isAllowed(webContents, permission)),
  );
  session.defaultSession.setPermissionCheckHandler(isAllowed);
}
