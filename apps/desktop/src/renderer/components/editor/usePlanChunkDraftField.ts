import { useCallback, useState } from "react";

export function useDraftField(
  committedValue: string,
  commit: (value: string) => void,
  validateDraft: (value: string) => string | null,
) {
  const [draft, setDraft] = useState(committedValue);
  const [localError, setLocalError] = useState<string | null>(null);

  const commitDraft = useCallback(() => {
    const error = validateDraft(draft);
    if (error) {
      setLocalError(error);
      return false;
    }
    setLocalError(null);
    commit(draft);
    return true;
  }, [commit, draft, validateDraft]);

  const restoreCommitted = useCallback(() => {
    setDraft(committedValue);
    setLocalError(null);
  }, [committedValue]);

  return {
    draft,
    setDraft,
    localError,
    clearLocalError: () => setLocalError(null),
    commitDraft,
    restoreCommitted,
  };
}

export type PlanChunkDraftField = ReturnType<typeof useDraftField>;
