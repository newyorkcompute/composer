// @vitest-environment jsdom
import "../../../test/setup-react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { PanelResizeSeparator } from "./PanelResizeSeparator";

function renderSeparator(
  overrides: Partial<React.ComponentProps<typeof PanelResizeSeparator>> = {},
) {
  const props = {
    orientation: "horizontal" as const,
    value: 200,
    min: 140,
    max: 520,
    defaultValue: 200,
    onChange: vi.fn(),
    onCommit: vi.fn(),
    label: "Resize piano roll",
    ...overrides,
  };

  return {
    ...props,
    ...render(<PanelResizeSeparator {...props} />),
  };
}

describe("PanelResizeSeparator", () => {
  it("exposes separator accessibility attributes", () => {
    renderSeparator();

    const separator = screen.getByRole("separator", {
      name: "Resize piano roll",
    });

    expect(separator).toHaveAttribute("aria-orientation", "horizontal");
    expect(separator).toHaveAttribute("aria-valuenow", "200");
    expect(separator).toHaveAttribute("aria-valuemin", "140");
    expect(separator).toHaveAttribute("aria-valuemax", "520");
  });

  it("commits keyboard resize changes", async () => {
    const user = userEvent.setup();
    const { onCommit } = renderSeparator();

    const separator = screen.getByRole("separator", {
      name: "Resize piano roll",
    });
    separator.focus();

    await user.keyboard("{ArrowUp}");

    expect(onCommit).toHaveBeenCalledWith(208);
  });

  it("resets to the default value on double click", async () => {
    const user = userEvent.setup();
    const { onCommit } = renderSeparator({ value: 280, defaultValue: 200 });

    await user.dblClick(
      screen.getByRole("separator", { name: "Resize piano roll" }),
    );

    expect(onCommit).toHaveBeenCalledWith(200);
  });
});
