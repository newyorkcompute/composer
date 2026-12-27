// @vitest-environment jsdom

import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ClipLoopSeparators } from "./ClipLoopSeparators";

function countLines(beats: number[], clipWidthPx: number) {
  const { container } = render(
    <ClipLoopSeparators beats={beats} durationBeats={16} clipWidthPx={clipWidthPx} />,
  );
  return container.querySelectorAll(".editor-clip-loop-separator").length;
}

describe("ClipLoopSeparators", () => {
  it("draws a line where each round starts", () => {
    expect(countLines([4, 8, 12], 384)).toBe(3);
  });

  it("draws none when they would cover the clip", () => {
    const rounds = Array.from({ length: 15_999 }, (_, index) => (index + 1) / 1000);
    expect(countLines(rounds, 384)).toBe(0);
    expect(countLines([4, 8, 12], 10)).toBe(0);
  });
});
