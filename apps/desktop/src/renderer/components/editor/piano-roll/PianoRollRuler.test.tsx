// @vitest-environment jsdom
import "../../../../test/setup-react";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { PIANO_KEYBOARD_WIDTH } from "@/lib/editor/piano-roll";
import { PianoRollRuler } from "./PianoRollRuler";

function renderRuler(
  overrides: Partial<React.ComponentProps<typeof PianoRollRuler>> = {},
) {
  const props = {
    contentWidth: 800,
    scrollLeft: 50,
    beatGridBackgroundImage: "linear-gradient(red, blue)",
    hasSelectedClip: false,
    rulerTicks: [],
    pixelsPerBeat: 24,
    ...overrides,
  };

  const view = render(<PianoRollRuler {...props} />);
  const ruler = document.querySelector(
    ".editor-piano-roll-ruler",
  ) as HTMLElement;

  return { ...view, ruler, props };
}

describe("PianoRollRuler", () => {
  it("renders an empty ruler without ticks when no clip is selected", () => {
    const { ruler } = renderRuler({ hasSelectedClip: false });

    expect(ruler).toHaveClass("is-empty");
    expect(document.querySelectorAll(".editor-piano-roll-ruler-tick")).toHaveLength(
      0,
    );
  });

  it("renders bar ticks when a clip is selected", () => {
    renderRuler({
      hasSelectedClip: true,
      rulerTicks: [
        { localBeat: 0, barNumber: 1 },
        { localBeat: 4, barNumber: 2 },
      ],
    });

    expect(screen.getByText("1")).toBeInTheDocument();
    expect(screen.getByText("2")).toBeInTheDocument();
    expect(document.querySelector(".editor-piano-roll-ruler")).not.toHaveClass(
      "is-empty",
    );
  });

  it("applies scroll transform and layout styles", () => {
    const { ruler } = renderRuler({
      contentWidth: 960,
      scrollLeft: 120,
      beatGridBackgroundImage: "url(grid.png)",
    });
    const gutter = document.querySelector(
      ".editor-piano-roll-ruler-gutter",
    ) as HTMLElement;

    expect(gutter.style.getPropertyValue("--keyboard-width")).toBe(
      `${PIANO_KEYBOARD_WIDTH}px`,
    );
    expect(ruler.style.getPropertyValue("--ruler-width")).toBe("960px");
    expect(ruler.style.getPropertyValue("--ruler-shift")).toBe(
      "translateX(-120px)",
    );
    expect(ruler.style.getPropertyValue("--ruler-grid")).toContain("grid.png");
  });
});
