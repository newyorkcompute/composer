"use client";

import { useEffect, useEffectEvent } from "react";

const DIALOGS = "[role=dialog], [role=alertdialog]";
const CHAT_BOX = ".editor-composer textarea";

/** On a layout such as Cyrillic, the I key gives no Latin letter. On Dvorak it gives a C, for Copy. */
const isLetterI = ({ key, code }: KeyboardEvent) =>
  /^[a-z]$/i.test(key) ? key.toLowerCase() === "i" : code === "KeyI";

/** Command+I puts the cursor in the chat, opening it first. From inside the chat box, it hides it. */
export function useChatShortcut({
  isOpen,
  onOpen,
  onClose,
}: {
  isOpen: boolean;
  onOpen: () => void;
  onClose: () => void;
}): void {
  const press = useEffectEvent((target: Element | null) => {
    if (isOpen && target?.matches(CHAT_BOX)) onClose();
    else onOpen();
  });

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const isShortcut =
        isLetterI(event) &&
        (event.metaKey || event.ctrlKey) &&
        !event.altKey &&
        !event.shiftKey;
      const target = event.target instanceof Element ? event.target : null;
      if (!isShortcut || event.repeat || target?.closest(DIALOGS)) return;
      event.preventDefault();
      press(target);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
}
