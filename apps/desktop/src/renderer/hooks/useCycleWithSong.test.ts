// @vitest-environment jsdom
import "../../test/setup-react";
import { act, renderHook } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import type { CycleBeatRange } from "@/lib/editor/cycle-range-edit";
import { useCycleWithSong } from "./useCycleWithSong";

const VERSE = { startBeat: 0, endBeat: 16 };
const MOVED = { startBeat: 32, endBeat: 48 };

function renderCycle() {
  return renderHook(
    ({ revision }) => {
      const [range, setRange] = useState<CycleBeatRange | null>(VERSE);
      return { range, setRange, ...useCycleWithSong(revision, setRange) };
    },
    { initialProps: { revision: 4 } },
  );
}

describe("useCycleWithSong", () => {
  it("takes the cycle along, and back and forth with Undo and Redo", () => {
    const { result, rerender } = renderCycle();
    act(() => result.current.moveCycleWithSong(VERSE, MOVED));
    rerender({ revision: 5 });
    expect(result.current.range).toBe(MOVED);
    expect(result.current.wasMovedWithSong(MOVED)).toBe(true);
    rerender({ revision: 4 });
    expect(result.current.range).toBe(VERSE);
    rerender({ revision: 5 });
    expect(result.current.range).toBe(MOVED);
  });

  it("leaves a cycle that the user has moved since", () => {
    const { result, rerender } = renderCycle();
    act(() => result.current.moveCycleWithSong(VERSE, MOVED));
    rerender({ revision: 5 });
    const own = { startBeat: 4, endBeat: 8 };
    act(() => result.current.setRange(own));
    rerender({ revision: 4 });
    expect(result.current.range).toBe(own);
    expect(result.current.wasMovedWithSong(own)).toBe(false);
  });
});
