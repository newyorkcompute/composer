"use client";

import { useEffect } from "react";
import { toast } from "@composer/ui/components/toast";

export interface Notice {
  kind: "progress" | "info" | "success" | "error";
  message: string;
  /** Stays until someone closes it. Progress always stays. */
  isKept?: boolean;
  action?: { label: string; onAction: () => void };
}

const TYPES = { progress: "loading", info: "info", success: "success", error: "error" } as const;
/** Errors say what to do next, which takes longer to read. */
const VISIBLE_MS = { info: 8000, success: 5000, error: 12_000 };

/** Shows a notice for as long as it is set, and clears it once it is closed or has been read. */
export function useNoticeToast(id: string, notice: Notice | null, clear: (none: null) => void) {
  useEffect(() => {
    if (!notice) {
      toast.dismiss(id);
      return;
    }
    const { kind, message, isKept, action } = notice;
    const isProgress = kind === "progress";
    toast({
      id,
      type: TYPES[kind],
      title: message,
      action,
      duration: isProgress || isKept ? Infinity : VISIBLE_MS[kind],
      dismissible: !isProgress,
      onDismiss: () => clear(null),
    });
  }, [clear, id, notice]);
}
