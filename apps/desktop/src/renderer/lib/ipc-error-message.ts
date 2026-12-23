const REMOTE_ERROR = /^Error invoking remote method '[^']+': (?:\w*Error: )?/;

/** The main process's own message, without the wrapper Electron adds, or null if it sent none. */
export function ipcErrorMessage(error: unknown): string | null {
  if (!(error instanceof Error) || !REMOTE_ERROR.test(error.message)) return null;
  return error.message.replace(REMOTE_ERROR, "");
}

/** A message to show for any error, whichever process it came from. */
export function errorMessage(error: unknown, fallback: string): string {
  if (!(error instanceof Error)) return fallback;
  return ipcErrorMessage(error) ?? error.message;
}
