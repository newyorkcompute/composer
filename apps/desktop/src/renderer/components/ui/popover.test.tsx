// @vitest-environment jsdom
import "../../../test/setup-react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import {
  Popover,
  PopoverClose,
  PopoverContent,
  PopoverDescription,
  PopoverTitle,
  PopoverTrigger,
} from "./popover";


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
});
