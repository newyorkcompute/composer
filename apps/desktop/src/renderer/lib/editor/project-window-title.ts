const FALLBACK_WINDOW_TITLE = "Composer";

/** Native window title for the open song. Empty names stay on the app name. */
export function projectWindowTitle(projectName: string): string {
  const name = projectName.trim();
  return name.length > 0 ? name : FALLBACK_WINDOW_TITLE;
}
