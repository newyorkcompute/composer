// @vitest-environment jsdom
import "../../../test/setup-react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createAgent } from "@ui-sdk/react/agent";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { Slider } from "./slider";

const agent = createAgent();

describe("Slider", () => {
  it("supports single-value array, keyboard navigation, aria-valuetext, and indicator sizing", async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    const onValueCommit = vi.fn();

    function ControlledSlider() {
      const [value, setValue] = useState([50]);
      return (
        <Slider
          id="volume-slider"
          min={0}
          max={100}
          step={5}
          value={value}
          aria-label="Track volume"
          aria-valuetext={`${value[0]}%`}
          onValueChange={(next) => {
            onValueChange(next);
            setValue(next);
          }}
          onValueCommit={onValueCommit}
        />
      );
    }

    const { container } = render(<ControlledSlider />);
    const slider = screen.getByRole("slider", { name: "Track volume" });
    expect(slider.closest('[data-slot="slider"]')).toHaveAttribute(
      "id",
      "volume-slider",
    );
    expect(slider).toHaveAttribute("aria-valuetext", "50%");

    const indicator = container.querySelector('[data-slot="slider-indicator"]');
    expect(indicator).toHaveStyle({ width: "50%" });

    slider.focus();
    await user.keyboard("{ArrowRight}");
    expect(onValueChange).toHaveBeenLastCalledWith([55]);
    expect(onValueCommit).toHaveBeenLastCalledWith(
      [55],
      expect.objectContaining({ reason: "step-key" }),
    );
    expect(slider).toHaveAttribute("aria-valuetext", "55%");
    expect(indicator).toHaveStyle({ width: "55%" });

    await user.keyboard("{End}");
    expect(onValueChange).toHaveBeenLastCalledWith([100]);
    expect(slider).toHaveAttribute("aria-valuetext", "100%");

    await user.keyboard("{Home}");
    expect(onValueChange).toHaveBeenLastCalledWith([0]);
    expect(slider).toHaveAttribute("aria-valuetext", "0%");
  });

  it("renders multiple thumbs for range values and respects disabled state", async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    const { container, rerender } = render(
      <Slider
        min={0}
        max={100}
        defaultValue={[20, 80]}
        aria-label="Loop range"
      />,
    );

    const thumbs = screen.getAllByRole("slider", { name: "Loop range" });
    expect(thumbs).toHaveLength(2);
    const indicator = container.querySelector('[data-slot="slider-indicator"]');
    expect(indicator).toHaveStyle({ width: "60%" });

    rerender(
      <Slider
        min={0}
        max={100}
        value={[40]}
        disabled
        aria-label="Locked volume"
        onValueChange={onValueChange}
      />,
    );
    const disabledSlider = screen.getByRole("slider", {
      name: "Locked volume",
    });
    expect(disabledSlider).toBeDisabled();
    expect(disabledSlider.closest('[data-slot="slider"]')).toHaveAttribute(
      "data-disabled",
    );
    disabledSlider.focus();
    await user.keyboard("{ArrowRight}");
    expect(onValueChange).not.toHaveBeenCalled();
  });

  it("exposes slider control to the UI SDK agent", async () => {
    const onValueChange = vi.fn();

    function AgentSlider() {
      const [value, setValue] = useState([25]);
      return (
        <Slider
          min={0}
          max={100}
          step={1}
          value={value}
          aria-label="Master gain"
          onValueChange={(next) => {
            onValueChange(next);
            setValue(next);
          }}
        />
      );
    }

    render(<AgentSlider />);

    const components = agent
      .snapshot()
      .filter((entry) => !entry.offPage && entry.component !== "more");
    for (const entry of components) {
      expect(
        entry.label,
        `${entry.component} ${entry.ref} has no name`,
      ).toBeTruthy();
    }
    expect(components.map((entry) => entry.label)).toContain("Master gain");

    const result = await agent.act({
      steps: [{ ref: "Master gain", action: "setValue", args: [[75]] }],
    });
    expect(result.ok, result.error?.message).toBe(true);
    expect(onValueChange).toHaveBeenCalledWith([75]);
    expect(screen.getByRole("slider", { name: "Master gain" })).toHaveValue(
      "75",
    );
  });
});
