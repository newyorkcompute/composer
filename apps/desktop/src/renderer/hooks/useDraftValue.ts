import { useState } from "react";

/**
 * A value being dragged or typed, shown instead of the saved one until the
 * draft is cleared. Without a draft, changes made elsewhere show at once.
 */
export function useDraftValue<Value extends number | string>(saved: Value) {
  const [draft, setDraft] = useState<Value | null>(null);
  return {
    value: draft ?? saved,
    setDraft: (next: Value) => setDraft(next === saved ? null : next),
    clearDraft: () => setDraft(null),
  };
}
