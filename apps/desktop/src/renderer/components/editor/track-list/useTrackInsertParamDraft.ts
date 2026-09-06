import { useRef, useState } from "react";

/** Local slider draft that commits once on release for undo-friendly insert edits. */
export function useTrackInsertParamDraft(
  committedValue: number,
  onCommit: (value: number) => void,
) {
  const [draftOverride, setDraftOverride] = useState<number | null>(null);
  const isDraggingRef = useRef(false);

  const activeOverride =
    draftOverride !== null && draftOverride !== committedValue ? draftOverride : null;
  const draftValue = activeOverride ?? committedValue;

  const beginDrag = () => {
    isDraggingRef.current = true;
    setDraftOverride(committedValue);
  };

  const setDraftValue = (value: number) => {
    setDraftOverride(value);
  };

  const cancelDrag = () => {
    isDraggingRef.current = false;
    setDraftOverride(null);
  };

  const commitDrag = ([value]: number[]) => {
    isDraggingRef.current = false;
    onCommit(value);
    setDraftOverride(null);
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
