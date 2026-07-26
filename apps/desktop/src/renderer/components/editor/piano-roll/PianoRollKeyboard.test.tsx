// @vitest-environment jsdom
import "../../../../test/setup-react";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { PianoRollKeyboard } from "./PianoRollKeyboard";

describe("PianoRollKeyboard", () => {
  it("renders one key per visible pitch", () => {
    render(
      <PianoRollKeyboard
        rollHeight={65}
        rowHeight={13}
        visiblePitches={[60, 61, 62, 63, 64]}
      />,
    );

    expect(document.querySelectorAll(".editor-piano-key")).toHaveLength(5);
  });

  it("marks black and white keys", () => {
    render(
      <PianoRollKeyboard
        rollHeight={65}
        rowHeight={13}
        visiblePitches={[60, 61, 62, 63, 64]}
      />,
    );

    expect(document.querySelectorAll(".editor-piano-key.is-black")).toHaveLength(
      2,
    );
    expect(document.querySelectorAll(".editor-piano-key.is-white")).toHaveLength(
      3,
    );
  });

  it("shows C note labels only on C pitches", () => {
    render(
      <PianoRollKeyboard
        rollHeight={65}
        rowHeight={13}
        visiblePitches={[59, 60, 61]}
      />,
    );

    expect(screen.getByText("C4")).toBeInTheDocument();
    expect(screen.queryByText("B3")).not.toBeInTheDocument();
    expect(screen.queryByText("C#4")).not.toBeInTheDocument();
    expect(document.querySelectorAll(".editor-piano-key.is-c-note")).toHaveLength(
      1,
    );
  });
});
