// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "./dialog";

describe("Dialog", () => {
  it("opens with its name and description, and gives the focus back when it closes", async () => {
    const user = userEvent.setup();
    render(
      <Dialog>
        <DialogTrigger>Settings</DialogTrigger>
        <DialogBackdrop />
        <DialogContent className="w-96">
          <DialogTitle>Audio settings</DialogTitle>
          <DialogDescription>Choose where the sound goes.</DialogDescription>
          <DialogClose variant="outline" size="sm">
            Done
          </DialogClose>
        </DialogContent>
      </Dialog>,
    );
    const trigger = screen.getByRole("button", { name: "Settings" });

    await user.click(trigger);
    const dialog = screen.getByRole("dialog", { name: "Audio settings" });
    expect(dialog).toHaveAccessibleDescription("Choose where the sound goes.");
    // The caller's width replaces the dialog's own.
    expect(dialog).toHaveClass("w-96");
    expect(dialog.className).not.toContain("w-[min(42rem");

    await user.click(screen.getByRole("button", { name: "Done" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();

    await user.click(trigger);
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});
