import type { ProjectContentSnapshot } from "../../src/renderer/hooks/project-store-subscription";

type Fiber = {
  child: Fiber | null;
  sibling: Fiber | null;
  memoizedProps: { value?: { getContentSnapshot?: () => ProjectContentSnapshot } } | null;
};

/**
 * Reads the song from React, because the window only draws the clips near the visible part.
 * It is the value of the provider in useProjectStore.tsx.
 */
export function readContent(document: Document): ProjectContentSnapshot {
  const root = document.getElementById("root") as unknown as Record<string, Fiber>;
  const key = Object.keys(root).find((name) => name.startsWith("__reactContainer$"));
  const waiting = key ? [root[key]] : [];
  for (let fiber = waiting.pop(); fiber; fiber = waiting.pop()) {
    const read = fiber.memoizedProps?.value?.getContentSnapshot;
    if (read) return read();
    if (fiber.sibling) waiting.push(fiber.sibling);
    if (fiber.child) waiting.push(fiber.child);
  }
  throw new Error("The song's provider is not in the window.");
}
