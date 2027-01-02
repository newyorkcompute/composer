"use client";

import { useEffect, useState } from "react";
import { createPopoverController } from "@ui-sdk/react/popover";

/** Whether there is news since an update, and the card that tells it. */
export function useUpdateNews() {
  const [isUnseen, setIsUnseen] = useState(false);
  const [card] = useState(() => createPopoverController());

  useEffect(() => {
    const check = () =>
      void window.composer.updates.hasNews().then((hasNews) => {
        // The line that opened the card stays until it closes, so that nothing moves meanwhile.
        if (!card.isOpen()) setIsUnseen(hasNews);
      });
    check();
    // By then it can be too old, or seen in another window.
    window.addEventListener("focus", check);
    return () => window.removeEventListener("focus", check);
  }, [card]);

  const onCardOpenChange = (open: boolean) => {
    if (open) void window.composer.updates.markNewsSeen();
    else setIsUnseen(false);
  };

  return { isUnseen, card, onCardOpenChange };
}

export type UpdateNews = ReturnType<typeof useUpdateNews>;
