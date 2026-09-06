let composerChatBusy = false;
const listeners = new Set<() => void>();

function notify(): void {
  for (const listener of listeners) {
    listener();
  }
}

export function getComposerChatBusy(): boolean {
  return composerChatBusy;
}

export function setComposerChatBusy(busy: boolean): void {
  if (composerChatBusy === busy) return;
  composerChatBusy = busy;
  notify();
}

export function subscribeComposerChatBusy(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
