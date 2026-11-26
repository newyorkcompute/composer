// @vitest-environment jsdom
import "../../../test/setup-react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { Button } from "./button";
import {
  Tooltip,
  TooltipContent,
  TooltipShortcut,
  TooltipTrigger,
} from "./tooltip";

describe("Tooltip", () => {
  it("opens on keyboard focus, describes its trigger, and closes on Escape", async () => {
    const user = userEvent.setup();
    render(
      <Tooltip delay={0}>
        <TooltipTrigger render={<Button type="button" aria-label="Undo" />}>
          Undo
        </TooltipTrigger>
        <TooltipContent>
          Undo last edit
          <TooltipShortcut>⌘Z</TooltipShortcut>
        </TooltipContent>
      </Tooltip>,
    );

    const trigger = screen.getByRole("button", { name: "Undo" });
    const tooltip = screen.getByRole("tooltip", { hidden: true });
    expect(tooltip).toHaveAttribute("hidden");
    expect(trigger).toHaveAccessibleDescription(/Undo last edit/);

    await user.tab();
    expect(trigger).toHaveFocus();
    expect(tooltip).not.toHaveAttribute("hidden");
    expect(tooltip).toHaveAttribute("data-open");
    expect(
      tooltip.querySelector('[data-slot="tooltip-arrow"]'),
    ).toBeInTheDocument();

    await user.keyboard("{Escape}");
    expect(tooltip).toHaveAttribute("hidden");
    expect(trigger).toHaveFocus();
  });

  it("supports hover with controlled open state", () => {
    function ControlledTooltip() {
      const [open, setOpen] = useState(false);
      return (
        <Tooltip open={open}>
          <TooltipTrigger
            render={
              <div
                data-testid="volume-hit-target"
                onPointerEnter={() => setOpen(true)}
                onPointerLeave={() => setOpen(false)}
              />
            }
          >
            <button type="button" onClick={() => setOpen((prev) => !prev)}>
              Toggle volume tip
            </button>
          </TooltipTrigger>
          <TooltipContent side="top" sideOffset={5}>
            0.0 dB
          </TooltipContent>
        </Tooltip>
      );
    }

    const { rerender } = render(<ControlledTooltip />);
    const tooltip = screen.getByRole("tooltip", { hidden: true });
    expect(tooltip).toHaveAttribute("hidden");

    rerender(
      <Tooltip open>
        <TooltipTrigger render={<div />}>
          <span>0.0 dB target</span>
        </TooltipTrigger>
        <TooltipContent side="top" sideOffset={5}>
          0.0 dB
        </TooltipContent>
      </Tooltip>,
    );
    expect(screen.getByRole("tooltip")).toHaveTextContent("0.0 dB");
  });

  it("keeps focusableWhenDisabled buttons reachable for keyboard tooltip users without firing presses", async () => {
    const user = userEvent.setup();
    const onPaste = vi.fn();
    render(
      <Tooltip delay={0}>
        <TooltipTrigger
          render={
            <Button
              type="button"
              disabled
              focusableWhenDisabled
              aria-label="Paste clips"
              onClick={onPaste}
            />
          }
        >
          Paste
        </TooltipTrigger>
        <TooltipContent>Paste at playhead</TooltipContent>
      </Tooltip>,
    );

    const trigger = screen.getByRole("button", { name: "Paste clips" });
    expect(trigger).toHaveAttribute("aria-disabled", "true");
    expect(trigger).not.toBeDisabled();

    await user.tab();
    expect(trigger).toHaveFocus();
    expect(screen.getByRole("tooltip")).toHaveTextContent("Paste at playhead");

    await user.click(trigger);
    await user.keyboard("{Enter}");
    expect(onPaste).not.toHaveBeenCalled();
  });
});
