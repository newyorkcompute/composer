import type { StoreAction, ProjectStore } from "@composer/song";
import type { ChatToolDeps } from "@/lib/agent/chat-tool-deps";

/** What a chat tool needs, for a store that doesn't change during the test. */
export function chatToolDeps(
  store: ProjectStore,
  dispatch: (action: StoreAction) => void,
  overrides: Partial<ChatToolDeps> = {},
): ChatToolDeps {
  return { getStore: () => store, dispatch, getProjectGeneration: () => 0, ...overrides };
}
