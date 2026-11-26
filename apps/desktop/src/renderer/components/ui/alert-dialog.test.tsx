// @vitest-environment jsdom
import "../../../test/setup-react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createAgent } from "@ui-sdk/react/agent";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import {
  AlertDialog,
  AlertDialogBackdrop,
  AlertDialogClose,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  AlertDialogTrigger,
  ConfirmAlertDialog,
  createConfirm,
  type ConfirmAlertDialogPayload,
} from "./alert-dialog";

let approveAgentConfirm = false;
const agent = createAgent({
  allow: (step) => !step.confirm || approveAgentConfirm,
});

function ConfirmHarness({
  onResult,
}: {
  onResult: (confirmed: boolean) => void;
}) {
  const [confirm] = useState(() => createConfirm<ConfirmAlertDialogPayload>());

  return (
    <div>
      <button
        type="button"
        onClick={async () => {
          const ok = await confirm({
            title: 'Delete "Warm Pad"?',
            description: "This cannot be undone.",
            confirmLabel: "Delete profile",
            destructive: true,
          });
          onResult(ok);
        }}
      >
        Delete Warm Pad
      </button>
      <ConfirmAlertDialog
        controller={confirm.controller}
        agentConfirm="Permanently deletes this sound profile"
      />
    </div>
  );
}

describe("AlertDialog", () => {
  it("opens with focus on Cancel, ignores outside presses, and resolves false on Escape or Cancel", async () => {
    const user = userEvent.setup();
    const onResult = vi.fn();
    render(<ConfirmHarness onResult={onResult} />);

    const trigger = screen.getByRole("button", { name: "Delete Warm Pad" });
    await user.click(trigger);

    const dialog = await screen.findByRole("alertdialog", {
      name: 'Delete "Warm Pad"?',
    });
    expect(dialog).toHaveAccessibleDescription("This cannot be undone.");
    expect(screen.getByRole("button", { name: "Cancel" })).toHaveFocus();

    await user.pointer({ target: document.body, keys: "[MouseLeft]" });
    expect(
      screen.getByRole("alertdialog", { name: 'Delete "Warm Pad"?' }),
    ).toBeInTheDocument();

    await user.keyboard("{Escape}");
    await waitFor(() => {
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    });
    expect(onResult).toHaveBeenCalledWith(false);
    expect(trigger).toHaveFocus();

    await user.click(trigger);
    await screen.findByRole("alertdialog", { name: 'Delete "Warm Pad"?' });
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => {
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    });
    expect(onResult).toHaveBeenLastCalledWith(false);
    expect(trigger).toHaveFocus();
  });

  it("resolves true when confirming via keyboard or click", async () => {
    const user = userEvent.setup();
    const onResult = vi.fn();
    render(<ConfirmHarness onResult={onResult} />);

    const trigger = screen.getByRole("button", { name: "Delete Warm Pad" });
    await user.click(trigger);

    await screen.findByRole("alertdialog", { name: 'Delete "Warm Pad"?' });
    expect(screen.getByRole("button", { name: "Cancel" })).toHaveFocus();

    await user.tab();
    expect(
      screen.getByRole("button", { name: "Delete profile" }),
    ).toHaveFocus();

    await user.tab();
    expect(screen.getByRole("button", { name: "Cancel" })).toHaveFocus();

    await user.click(screen.getByRole("button", { name: "Delete profile" }));
    await waitFor(() => {
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    });
    expect(onResult).toHaveBeenCalledWith(true);
  });

  it("gates destructive confirmation for the UI SDK agent", async () => {
    const onConfirm = vi.fn();
    approveAgentConfirm = false;

    render(
      <AlertDialog
        onOpenChange={(open, details) => {
          if (!open && details.returnValue === "confirm") {
            onConfirm();
          }
        }}
      >
        <AlertDialogTrigger>Delete item</AlertDialogTrigger>
        <AlertDialogBackdrop />
        <AlertDialogContent>
          <AlertDialogTitle>Delete item permanently?</AlertDialogTitle>
          <AlertDialogDescription>
            This removes the item and cannot be undone.
          </AlertDialogDescription>
          <AlertDialogClose>Cancel</AlertDialogClose>
          <AlertDialogClose
            value="confirm"
            data-agent-confirm="Permanently deletes this item"
          >
            Delete forever
          </AlertDialogClose>
        </AlertDialogContent>
      </AlertDialog>,
    );

    const components = agent
      .snapshot()
      .filter((entry) => !entry.offPage && entry.component !== "more");
    for (const entry of components) {
      expect(
        entry.label,
        `${entry.component} ${entry.ref} has no name`,
      ).toBeTruthy();
    }
    expect(components.map((entry) => entry.label)).toContain("Delete item");

    const refused = await agent.act({
      steps: [
        { ref: "Delete item", action: "press", args: ["Delete forever"] },
      ],
    });
    expect(refused.ok).toBe(false);
    expect(onConfirm).not.toHaveBeenCalled();

    approveAgentConfirm = true;
    const approved = await agent.act({
      steps: [
        { ref: "Delete item", action: "press", args: ["Delete forever"] },
      ],
    });
    expect(approved.ok, approved.error?.message).toBe(true);
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });
});
