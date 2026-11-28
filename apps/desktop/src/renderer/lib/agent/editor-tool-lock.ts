let tail: Promise<void> = Promise.resolve();

/**
 * Serializes editor tool execution so Composer chat and the local MCP server
 * take turns on the project store.
 */
export function withEditorToolLock<T>(task: () => Promise<T>): Promise<T> {
  const run = tail.then(task, task);
  tail = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}
