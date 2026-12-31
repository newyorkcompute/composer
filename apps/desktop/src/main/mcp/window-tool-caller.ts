import type { McpToolCaller } from "../../shared/mcp-rpc";
import type { ProjectWindow } from "../project-window";
import type { ProjectWindows } from "../project-windows";

type OpenWindows = Pick<ProjectWindows, "all" | "current">;

/**
 * Keeps one connected app on the window that was in front at its first call, so that its edits
 * don't jump to another song when the person switches windows. Once that window has closed, the app
 * has to look at the project in front before it can change it.
 */
export function createWindowToolCaller(windows: OpenWindows): McpToolCaller {
  let window: ProjectWindow | null = null;
  return {
    callTool: async (name, input) => {
      if (window?.isClosed) {
        const next = windows.current;
        if (name !== "getProjectOverview" || !next) {
          throw new Error(
            "The Composer window you were working in was closed. Call getProjectOverview to continue with the project in the window that is in front.",
          );
        }
        const overview = await next.toolBridge.call(name, input);
        window = next; // Only now has the app seen the other project.
        return overview;
      }
      window ??= windows.current;
      if (!window) throw new Error("Composer editor is not open.");
      return window.toolBridge.call(name, input);
    },
  };
}

/** For an app that doesn't say which connection a call belongs to. */
export function callToolInOnlyWindow(windows: OpenWindows): McpToolCaller["callTool"] {
  return async (name, input) => {
    if (windows.all.length > 1) {
      throw new Error(
        "Several Composer windows are open. Send the Mcp-Session-Id header that initialize returned, so that your calls stay in one of them.",
      );
    }
    return createWindowToolCaller(windows).callTool(name, input);
  };
}
