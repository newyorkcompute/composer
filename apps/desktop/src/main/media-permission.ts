import type { WebContents } from "electron";
import { session, systemPreferences } from "electron";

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

/**
 * Waits for the answer to macOS's own question. Without this, a microphone opens at once and stays
 * silent until someone allows it, or for good if they don't.
 */
const isAllowedBySystem = (permission: string) =>
  permission === "media" && process.platform === "darwin"
    ? systemPreferences.askForMediaAccess("microphone")
    : Promise.resolve(true);

/** Let the app's own windows, and nothing else, use what it records from and copy text. */
export function configureMediaPermissions(
  isOwnWindow: (webContents: WebContents | null) => boolean,
): void {
  const isAllowed = (webContents: WebContents | null, permission: string) =>
    isOwnWindow(webContents) && ALLOWED_PERMISSIONS.has(permission);

  session.defaultSession.setPermissionRequestHandler(
    (webContents, permission, callback) => {
      if (!isAllowed(webContents, permission)) return callback(false);
      void isAllowedBySystem(permission).then(callback, () => callback(false));
    },
  );
  session.defaultSession.setPermissionCheckHandler(isAllowed);
}
