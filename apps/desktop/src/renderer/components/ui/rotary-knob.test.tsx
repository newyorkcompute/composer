// @vitest-environment jsdom
import "../../../test/setup-react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { RotaryKnob } from "./rotary-knob";

describe("RotaryKnob", () => {
  it("commits stepped keyboard nudges", async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    const onValueCommit = vi.fn();

    render(
      <RotaryKnob
        aria-label="Low"
        value={0}
        min={-12}
        max={12}
        step={0.5}
        onValueChange={onValueChange}
        onValueCommit={onValueCommit}
      />,
    );

    const knob = screen.getByRole("slider", { name: "Low" });
    knob.focus();
    await user.keyboard("{ArrowRight}");

    expect(onValueChange).toHaveBeenCalledWith(0.5);
    expect(onValueCommit).toHaveBeenCalledWith(0.5);
  });

  it("does not respond when disabled", async () => {
    const user = userEvent.setup();
    const onValueCommit = vi.fn();

    render(
      <RotaryKnob
        aria-label="Mid"
        value={0}
        min={-12}
        max={12}
        step={0.5}
        disabled
        onValueCommit={onValueCommit}
      />,
    );

    const knob = screen.getByRole("slider", { name: "Mid" });
    expect(knob).toHaveAttribute("data-disabled");
    knob.focus();
    await user.keyboard("{ArrowRight}");
    expect(onValueCommit).not.toHaveBeenCalled();
  });

  it("commits on pointer release after vertical drag", async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    const onValueCommit = vi.fn();
    const onPointerDragStart = vi.fn();

    render(
      <RotaryKnob
        aria-label="High"
        value={0}
        min={-12}
        max={12}
        step={0.5}
        onValueChange={onValueChange}
        onValueCommit={onValueCommit}
        onPointerDragStart={onPointerDragStart}
      />,
    );

    const knob = screen.getByRole("slider", { name: "High" });
    await user.pointer([
      { keys: "[MouseLeft>]", target: knob, coords: { clientX: 20, clientY: 40 } },
      { coords: { clientX: 20, clientY: 10 } },
      { keys: "[/MouseLeft]" },
    ]);

    expect(onPointerDragStart).toHaveBeenCalled();
    expect(onValueChange).toHaveBeenCalled();
    expect(onValueCommit).toHaveBeenCalled();
    const committed = onValueCommit.mock.calls.at(-1)?.[0] as number;
    expect(committed).toBeGreaterThan(0);
  });
});
