"use client";

import { useEffect, useEffectEvent, useRef } from "react";
import { toast } from "@composer/ui/components/toast";

export interface Notice {
  kind: "progress" | "info" | "success" | "error";
  message: string;
  /** Stays until someone closes it, as errors, progress and notices with an action always do. */
  isKept?: boolean;
  action?: { label: string; onAction: () => void };
}

const TYPES = { progress: "loading", info: "info", success: "success", error: "error" } as const;
const VISIBLE_MS = { info: 8000, success: 5000 };

function visibleMs({ kind, isKept, action }: Notice): number {
  return kind === "progress" || kind === "error" || isKept || action ? Infinity : VISIBLE_MS[kind];
}

/** Shows a notice for as long as it is set, and clears it once it is closed or has been read. */
export function useNoticeToast(id: string, notice: Notice | null, clear: (none: null) => void) {
  const shown = useRef<{ toastId: string; notice: Notice } | null>(null);
  const count = useRef(0);
  const clearNotice = useEffectEvent(() => clear(null));

  useEffect(() => {
    const before = shown.current;
    // Progress turns into its result in place. Anything else comes as a new toast, because an
    // updated one stays behind newer toasts.
    const continues = before?.notice.kind === "progress" && notice !== null;
    if (before && before.notice !== notice && !continues) {
      shown.current = null;
      toast.dismiss(before.toastId);
    }
    if (!notice) return;
    const toastId = continues ? before.toastId : `${id}-${(count.current += 1)}`;
    shown.current = { toastId, notice };
    toast({
      id: toastId,
      type: TYPES[notice.kind],
      title: notice.message,
      action: notice.action,
      duration: visibleMs(notice),
      dismissible: notice.kind !== "progress",
      onDismiss: () => {
        // The next notice may have taken its place already.
        if (shown.current?.toastId !== toastId) return;
        shown.current = null;
        clearNotice();
      },
    });
  }, [id, notice]);
}
