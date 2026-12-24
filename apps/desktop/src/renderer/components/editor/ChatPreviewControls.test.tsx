// @vitest-environment jsdom
import "../../../test/setup-react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { ChatPreviewControls } from "./ChatPreviewControls";
import type { PreviewTransaction } from "@composer/song";

const multiTakePreview: PreviewTransaction = {
  takes: [
    { id: "take-a", name: "Keep natural length", patches: [] },
    { id: "take-b", name: "Trim to bar grid", patches: [] },
    { id: "take-c", name: "Stretch to bar grid", patches: [] },
  ],
  activeTakeId: "take-a",
};

describe("ChatPreviewControls", () => {
  it("shows visible take names instead of opaque A/B/C labels", () => {
    render(
      <ChatPreviewControls
        preview={multiTakePreview}
        isBusy={false}
        onSelectTake={vi.fn()}
        onApply={vi.fn()}
        onReject={vi.fn()}
      />,
    );

    expect(screen.getByRole("button", { name: "Select Keep natural length take" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Select Trim to bar grid take" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Select Stretch to bar grid take" })).toBeTruthy();
    expect(screen.queryByText("A")).toBeNull();
  });

  it("fires onSelectTake with accessible pressed state", async () => {
    const user = userEvent.setup();
    const onSelectTake = vi.fn();

    render(
      <ChatPreviewControls
        preview={multiTakePreview}
        isBusy={false}
        onSelectTake={onSelectTake}
        onApply={vi.fn()}
        onReject={vi.fn()}
      />,
    );

    const keepButton = screen.getByRole("button", { name: "Select Keep natural length take" });
    expect(keepButton.getAttribute("aria-pressed")).toBe("true");

    await user.click(screen.getByRole("button", { name: "Select Stretch to bar grid take" }));
    expect(onSelectTake).toHaveBeenCalledWith("take-c");
  });

  it("disables take buttons while busy", () => {
    render(
      <ChatPreviewControls
        preview={multiTakePreview}
        isBusy
        onSelectTake={vi.fn()}
        onApply={vi.fn()}
        onReject={vi.fn()}
      />,
    );

    expect(
      screen.getByRole("button", { name: "Select Keep natural length take" }),
    ).toBeDisabled();
    expect(screen.getByRole("button", { name: "Apply" })).toBeDisabled();
  });
});
