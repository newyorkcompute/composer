import type {
  ProjectContentSnapshot,
  ProjectSelectionSnapshot,
} from "../../src/renderer/hooks/project-store-subscription";

type Fiber = {
  child: Fiber | null;
  sibling: Fiber | null;
  memoizedProps: {
    value?: {
      getContentSnapshot?: () => ProjectContentSnapshot;
      getSelectionSnapshot: () => ProjectSelectionSnapshot;
    };
  } | null;
};

/**
 * Reads the song and the selection from React, because the window only draws the clips near the visible part.
 * They come from the provider in useProjectStore.tsx. The selection inside the song can be older.
 */
export function readContent(document: Document): ProjectContentSnapshot & ProjectSelectionSnapshot {
  const root = document.getElementById("root") as unknown as Record<string, Fiber>;
  const key = Object.keys(root).find((name) => name.startsWith("__reactContainer$"));
  const waiting = key ? [root[key]] : [];
  for (let fiber = waiting.pop(); fiber; fiber = waiting.pop()) {
    const provider = fiber.memoizedProps?.value;
    if (provider?.getContentSnapshot) {
      return { ...provider.getContentSnapshot(), ...provider.getSelectionSnapshot() };
    }
    if (fiber.sibling) waiting.push(fiber.sibling);
    if (fiber.child) waiting.push(fiber.child);
  }
  throw new Error("The song's provider is not in the window.");
}
