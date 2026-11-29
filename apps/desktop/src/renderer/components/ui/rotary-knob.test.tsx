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
});
