// @vitest-environment jsdom
import "../../../../test/setup-react";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { PanKnob } from "./PanKnob";

function renderKnob(value = 0) {
  const onCommit = vi.fn();
  render(<PanKnob label="Bass pan" value={value} onCommit={onCommit} />);
  const knob = screen.getByRole("slider", { name: "Bass pan" });
  knob.setPointerCapture = vi.fn();
  return { knob, onCommit };
}

describe("PanKnob", () => {
  it("previews a drag and commits once on release", () => {
    const { knob, onCommit } = renderKnob();

    fireEvent.pointerDown(knob, { button: 0, clientX: 100, clientY: 100 });
    fireEvent.pointerMove(knob, { clientX: 130, clientY: 100 });
    expect(knob).toHaveAttribute("aria-valuetext", "50% right");
    expect(onCommit).not.toHaveBeenCalled();

    fireEvent.pointerUp(knob);
    expect(onCommit).toHaveBeenCalledExactlyOnceWith(0.5);
  });

  it("drops the drag on Escape", () => {
    const { knob, onCommit } = renderKnob();

    fireEvent.pointerDown(knob, { button: 0, clientX: 100, clientY: 100 });
    fireEvent.pointerMove(knob, { clientX: 40, clientY: 100 });
    fireEvent.keyDown(knob, { key: "Escape" });
    fireEvent.pointerUp(knob);

    expect(knob).toHaveAttribute("aria-valuetext", "Center");
    expect(onCommit).not.toHaveBeenCalled();
  });

  it("centers on double-click", () => {
    const { knob, onCommit } = renderKnob(-0.4);
    fireEvent.doubleClick(knob);
    expect(onCommit).toHaveBeenCalledExactlyOnceWith(0);
  });

  it("steps with the arrow keys and stops at the ends", () => {
    const { knob, onCommit } = renderKnob(0.98);
    fireEvent.keyDown(knob, { key: "ArrowRight" });
    expect(onCommit).toHaveBeenLastCalledWith(1);
    fireEvent.keyDown(knob, { key: "ArrowLeft" });
    expect(onCommit).toHaveBeenLastCalledWith(0.93);
  });
});
