// @vitest-environment jsdom
import "../../../test/setup-react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createAgent } from "@ui-sdk/react/agent";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import {
  Popover,
  PopoverClose,
  PopoverContent,
  PopoverDescription,
  PopoverTitle,
  PopoverTrigger,
} from "./popover";

const agent = createAgent();

describe("Popover", () => {
  it("opens, wires title/description, dismisses on Escape and outside click, and returns focus", async () => {
    const user = userEvent.setup();
    render(
      <div>
        <button type="button">Outside target</button>
        <Popover>
          <PopoverTrigger>Open details</PopoverTrigger>
          <PopoverContent>
            <PopoverTitle>Track details</PopoverTitle>
            <PopoverDescription>Inspect track metadata.</PopoverDescription>
            <button type="button">Action</button>
            <PopoverClose>Done</PopoverClose>
          </PopoverContent>
        </Popover>
      </div>,
    );

    const trigger = screen.getByRole("button", { name: "Open details" });
    expect(trigger).toHaveAttribute("aria-expanded", "false");

    await user.click(trigger);
    expect(trigger).toHaveAttribute("aria-expanded", "true");
    const dialog = screen.getByRole("dialog", { name: "Track details" });
    expect(dialog).toHaveAccessibleDescription("Inspect track metadata.");
    expect(screen.getByRole("button", { name: "Action" })).toHaveFocus();

    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();

    await user.click(trigger);
    expect(screen.getByRole("dialog", { name: "Track details" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Outside target" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    await user.click(trigger);
    await user.click(screen.getByRole("button", { name: "Done" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  it("supports controlled state and UI SDK agent actions", async () => {
    const onOpenChange = vi.fn();

    function ControlledPopover() {
      const [open, setOpen] = useState(false);
      return (
        <Popover
          open={open}
          onOpenChange={(next) => {
            onOpenChange(next);
            setOpen(next);
          }}
        >
          <PopoverTrigger>Filter options</PopoverTrigger>
          <PopoverContent>
            <PopoverTitle>Filter options</PopoverTitle>
            <PopoverClose>Close filters</PopoverClose>
          </PopoverContent>
        </Popover>
      );
    }

    render(<ControlledPopover />);

    const components = agent
      .snapshot()
      .filter((entry) => !entry.offPage && entry.component !== "more");
    for (const entry of components) {
      expect(
        entry.label,
        `${entry.component} ${entry.ref} has no name`,
      ).toBeTruthy();
    }
    expect(components.map((entry) => entry.label)).toContain("Filter options");

    const openResult = await agent.act({
      steps: [{ ref: "Filter options", action: "setOpen", args: [true] }],
    });
    expect(openResult.ok, openResult.error?.message).toBe(true);
    expect(onOpenChange).toHaveBeenCalledWith(true);
    expect(screen.getByRole("dialog", { name: "Filter options" })).toBeInTheDocument();

    const closeResult = await agent.act({
      steps: [{ ref: "Filter options", action: "setOpen", args: [false] }],
    });
    expect(closeResult.ok, closeResult.error?.message).toBe(true);
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});
