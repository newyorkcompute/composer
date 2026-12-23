type FileAction = "open" | "save" | "export" | "import";

const NOT_ALLOWED: Record<FileAction, string> = {
  open: "Composer isn't allowed to read that folder. Check its permissions, then try again.",
  save: "Composer isn't allowed to write to that folder. Choose File > Save As… and pick another one.",
  export: "Composer isn't allowed to write to that folder. Export again and pick another one.",
  import: "Composer isn't allowed to read that file. Copy it to another folder, then try again.",
};

const NOT_FOUND: Record<FileAction, string> = {
  open: "There is no Composer project there. It may have been moved, renamed or deleted. Choose File > Open… to find it.",
  save: "The project folder is no longer available. Reconnect its drive, or choose File > Save As… and pick another folder.",
  export: "That folder is no longer available. Export again and pick another one.",
  import: "That file is no longer available. Reconnect its drive or choose another file.",
};

const DISK_FULL = "The disk is full. Free up some space, then try again.";

/** What a failed file operation means and what to do next, or null for any other error. */
export function fileErrorMessage(error: unknown, action: FileAction): string | null {
  const code = error instanceof Error ? (error as NodeJS.ErrnoException).code : undefined;
  switch (code) {
    case "EACCES":
    case "EPERM":
    case "EROFS":
      return NOT_ALLOWED[action];
    case "ENOENT":
    case "ENOTDIR":
      return NOT_FOUND[action];
    case "ENOSPC":
    case "EDQUOT":
      return DISK_FULL;
    default:
      return null;
  }
}

/** Why a project did not open. Anything but a system error means its file could not be understood. */
export function projectOpenErrorMessage(error: unknown): string {
  console.error("Could not open Composer project:", error);
  return (
    fileErrorMessage(error, "open") ??
    "The project file is damaged, or a newer version of Composer saved it. Update Composer, or open a backup copy."
  );
}

/** Run a file operation, replacing system errors with ones a person can act on. */
export async function withReadableFileErrors<T>(
  action: FileAction,
  run: () => Promise<T>,
): Promise<T> {
  try {
    return await run();
  } catch (error) {
    const message = fileErrorMessage(error, action);
    if (!message) throw error;
    console.error(`Could not ${action}:`, error);
    throw new Error(message, { cause: error });
  }
}
