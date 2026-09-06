import { useCallback, useState } from "react";

export function useDraftField(
  committedValue: string,
  commit: (value: string) => boolean,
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
    return commit(draft);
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
