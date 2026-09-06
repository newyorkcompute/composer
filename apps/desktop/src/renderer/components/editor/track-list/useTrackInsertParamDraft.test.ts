// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { useTrackInsertParamDraft } from "./useTrackInsertParamDraft";

describe("useTrackInsertParamDraft", () => {
  it("syncs committed value when not dragging", () => {
    const onCommit = vi.fn();
    const { result, rerender } = renderHook(
      ({ value }) => useTrackInsertParamDraft(value, onCommit),
      { initialProps: { value: 0 } },
    );

    rerender({ value: 3 });
    expect(result.current.draftValue).toBe(3);
    expect(onCommit).not.toHaveBeenCalled();
  });

  it("keeps local draft while dragging and commits once", () => {
    const onCommit = vi.fn();
    const { result, rerender } = renderHook(
      ({ value }) => useTrackInsertParamDraft(value, onCommit),
      { initialProps: { value: 0 } },
    );

    act(() => {
      result.current.beginDrag();
      result.current.setDraftValue(4);
    });
    rerender({ value: 2 });
    expect(result.current.draftValue).toBe(4);

    act(() => {
      result.current.commitDrag([4]);
    });
    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(onCommit).toHaveBeenCalledWith(4);
  });

  it("restores committed value on cancel", () => {
    const onCommit = vi.fn();
    const { result } = renderHook(() => useTrackInsertParamDraft(2, onCommit));

    act(() => {
      result.current.beginDrag();
      result.current.setDraftValue(6);
      result.current.cancelDrag();
    });

    expect(result.current.draftValue).toBe(2);
    expect(onCommit).not.toHaveBeenCalled();
  });

  it("keeps keyboard-committed draft on blur when not dragging", () => {
    const onCommit = vi.fn();
    const { result, rerender } = renderHook(
      ({ value }) => useTrackInsertParamDraft(value, onCommit),
      { initialProps: { value: 0 } },
    );

    act(() => {
      result.current.setDraftValue(2);
      result.current.commitDrag([2]);
      result.current.handleBlur();
    });
    rerender({ value: 2 });

    expect(result.current.draftValue).toBe(2);
    expect(onCommit).toHaveBeenCalledWith(2);

    rerender({ value: 0 });
    expect(result.current.draftValue).toBe(0);
  });

  it("reverts draft on blur only while pointer drag is active", () => {
    const onCommit = vi.fn();
    const { result } = renderHook(() => useTrackInsertParamDraft(1, onCommit));

    act(() => {
      result.current.beginDrag();
      result.current.setDraftValue(5);
      result.current.handleBlur();
    });

    expect(result.current.draftValue).toBe(1);
    expect(onCommit).not.toHaveBeenCalled();
  });

  it("reflects external undo and redo immediately when idle", () => {
    const onCommit = vi.fn();
    const { result, rerender } = renderHook(
      ({ value }) => useTrackInsertParamDraft(value, onCommit),
      { initialProps: { value: 2 } },
    );

    rerender({ value: 5 });
    expect(result.current.draftValue).toBe(5);

    rerender({ value: 2 });
    expect(result.current.draftValue).toBe(2);
    expect(onCommit).not.toHaveBeenCalled();
  });
});
