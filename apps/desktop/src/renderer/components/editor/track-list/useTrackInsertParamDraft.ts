import { useEffect, useRef, useState } from "react";

/** Local slider draft that commits once on release for undo-friendly insert edits. */
export function useTrackInsertParamDraft(
  committedValue: number,
  onCommit: (value: number) => void,
) {
  const [draftValue, setDraftValue] = useState(committedValue);
  const isDraggingRef = useRef(false);

  useEffect(() => {
    if (isDraggingRef.current) return;
    setDraftValue(committedValue);
  }, [committedValue]);

  const beginDrag = () => {
    isDraggingRef.current = true;
    setDraftValue(committedValue);
  };

  const cancelDrag = () => {
    isDraggingRef.current = false;
    setDraftValue(committedValue);
  };

  const commitDrag = ([value]: number[]) => {
    isDraggingRef.current = false;
    setDraftValue(value);
    onCommit(value);
  };

  const handleBlur = () => {
    if (!isDraggingRef.current) return;
    cancelDrag();
  };

  return {
    draftValue,
    setDraftValue,
    beginDrag,
    cancelDrag,
    commitDrag,
    handleBlur,
  };
}
