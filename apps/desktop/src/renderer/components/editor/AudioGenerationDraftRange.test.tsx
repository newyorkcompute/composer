// @vitest-environment jsdom
import "../../../test/setup-react";
import { createRef } from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { AudioGenerationDraftRange } from "./AudioGenerationDraftRange";

describe("AudioGenerationDraftRange", () => {
  it("shows the draft bar span label for the range", () => {
    const clipAreaRef = createRef<HTMLDivElement>();
    render(
      <div ref={clipAreaRef}>
        <AudioGenerationDraftRange
          draftRange={{ startBar: 2, endBar: 6 }}
          pixelsPerBeat={40}
          beatsPerBar={4}
          projectLengthBars={32}
          clipAreaRef={clipAreaRef}
        />
      </div>,
    );

    expect(screen.getByText(/AI draft · 4 bars/)).toBeInTheDocument();
    expect(
      screen.getByLabelText("AI audio generation range, bars 3 through 6"),
    ).toBeInTheDocument();
  });

  it("nudges the range start when the start handle receives ArrowRight", async () => {
    const user = userEvent.setup();
    const onRangeChange = vi.fn();
    const clipAreaRef = createRef<HTMLDivElement>();
    render(
      <div ref={clipAreaRef}>
        <AudioGenerationDraftRange
          draftRange={{ startBar: 2, endBar: 6 }}
          pixelsPerBeat={40}
          beatsPerBar={4}
          projectLengthBars={32}
          clipAreaRef={clipAreaRef}
          onRangeChange={onRangeChange}
        />
      </div>,
    );

    const startHandle = screen.getByRole("button", {
      name: "Resize AI audio range start",
    });
    startHandle.focus();
    await user.keyboard("{ArrowRight}");
    expect(onRangeChange).toHaveBeenCalledTimes(1);
  });
});