type SaveChat = (isSongStored: boolean) => Promise<void>;

let current: SaveChat | null = null;

/** The open chat's way to save itself. Returns how to take it back. */
export function setChatSave(save: SaveChat): () => void {
  current = save;
  return () => {
    if (current === save) current = null;
  };
}

/** Saves the chat right away, because the window may close or another song may open next. */
export async function saveChatNow(isSongStored: boolean): Promise<void> {
  await current?.(isSongStored);
}
