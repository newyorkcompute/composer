import type { McpToolCaller } from "../../shared/mcp-rpc";
import type { ProjectWindow } from "../project-window";
import type { ProjectWindows } from "../project-windows";

type OpenWindows = Pick<ProjectWindows, "all" | "current">;

/**
 * Keeps one connected app on the window that was in front at its first call, so that its edits
 * don't jump to another song when the person switches windows.
 */
export function createWindowToolCaller(windows: OpenWindows): McpToolCaller {
  let window: ProjectWindow | null = null;
  return {
    callTool: async (name, input) => {
      if (window?.isClosed) {
        window = null;
        throw new Error(
          "The Composer window you were working in was closed. Your next call goes to the window that is in front, which has another project. Check it with getProjectOverview first.",
        );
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
