import type { BrowserWindow, WebContents } from "electron";
import { session } from "electron";

/** The microphone, and MIDI keyboards. Electron asks for `midiSysex` even for plain MIDI. */
const ALLOWED_PERMISSIONS: ReadonlySet<string> = new Set(["media", "midi", "midiSysex"]);

/** Let the app's own window, and nothing else, use the devices it records from. */
export function configureMediaPermissions(mainWindow: BrowserWindow): void {
  const trustedWebContentsId = mainWindow.webContents.id;
  const isAllowed = (webContents: WebContents | null, permission: string) =>
    webContents?.id === trustedWebContentsId && ALLOWED_PERMISSIONS.has(permission);

  session.defaultSession.setPermissionRequestHandler(
    (webContents, permission, callback) => callback(isAllowed(webContents, permission)),
  );
  session.defaultSession.setPermissionCheckHandler(isAllowed);
}
