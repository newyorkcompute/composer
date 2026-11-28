let chatBusy = false;
let editorControlDepth = 0;
let composerChatBusy = false;
const listeners = new Set<() => void>();

function notify(): void {
  for (const listener of listeners) {
    listener();
  }
}

function publish(): void {
  const next = chatBusy || editorControlDepth > 0;
  if (composerChatBusy === next) return;
  composerChatBusy = next;
  notify();
}

export function getComposerChatBusy(): boolean {
  return composerChatBusy;
}

export function setComposerChatBusy(busy: boolean): void {
  if (chatBusy === busy) return;
  chatBusy = busy;
  publish();
}

/** Count an in-flight editor control call, such as a local MCP tool call. */
export function beginEditorControlBusy(): void {
  editorControlDepth += 1;
  publish();
}

export function endEditorControlBusy(): void {
  if (editorControlDepth === 0) return;
  editorControlDepth -= 1;
  publish();
}

export function subscribeComposerChatBusy(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
