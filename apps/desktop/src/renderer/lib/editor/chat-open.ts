const STORAGE_KEY = "composer.chatOpen";

/** Whether the chat was open when Composer was last used, whichever song that was in. Closed at first. */
export function wasChatOpen(): boolean {
  return localStorage.getItem(STORAGE_KEY) === "true";
}

export function rememberChatOpen(isOpen: boolean): void {
  localStorage.setItem(STORAGE_KEY, String(isOpen));
}
