// @vitest-environment jsdom
import "../../test/setup-react";
import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Project } from "@composer/song";
import { DEMO_PROJECT } from "@composer/song/demo";
import { useClipTarget } from "./useClipTarget";

const dispatch = vi.fn();
let project: Project = DEMO_PROJECT;

vi.mock("@/hooks/useProjectStore", () => ({
  useProjectStore: () => ({ project, dispatch }),
}));

type Target = { clipId: string; trackId: string; barRange: { startBar: number; endBar: number } };

const target: Target = { clipId: "clip-1", trackId: "trk-1", barRange: { startBar: 0, endBar: 2 } };

/** Stands in for the real ones: gone without tracks, and follows the selected bars. */
function reconcile(next: Project, current: Target): Target | null {
  if (next.tracks.length === 0) return null;
  const { barRange } = next.selection;
  if (!barRange || barRange.endBar === current.barRange.endBar) return current;
  return { ...current, barRange };
}

describe("useClipTarget", () => {
  beforeEach(() => {
    dispatch.mockReset();
    project = { ...DEMO_PROJECT, selection: { ...DEMO_PROJECT.selection, barRange: null } };
  });

  it("selects the clip it opens, and clears", () => {
    const { result } = renderHook(() => useClipTarget(reconcile));
    act(() => result.current.openTarget(target));
    expect(result.current.target).toEqual(target);
    expect(dispatch).toHaveBeenCalledExactlyOnceWith({
      type: "SET_SELECTION",
      selection: {
        ...project.selection,
        trackIds: ["trk-1"],
        clipIds: ["clip-1"],
        barRange: target.barRange,
      },
    });
    act(() => result.current.clearTarget());
    expect(result.current.target).toBeNull();
  });

  it("follows the selected bars, and stays cleared when a deleted clip comes back", () => {
    const { result, rerender } = renderHook(() => useClipTarget(reconcile));
    act(() => result.current.openTarget(target));

    const barRange = { startBar: 0, endBar: 4 };
    project = { ...project, selection: { ...project.selection, barRange } };
    rerender();
    expect(result.current.target).toEqual({ ...target, barRange });

    const withClip = project;
    project = { ...project, tracks: [] };
    rerender();
    expect(result.current.target).toBeNull();

    project = withClip;
    rerender();
    expect(result.current.target).toBeNull();
  });
});
