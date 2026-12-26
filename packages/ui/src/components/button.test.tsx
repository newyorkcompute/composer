// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { Badge } from "./badge";
import { Button } from "./button";

describe("Button", () => {
  it("composes with the render prop and enforces focusableWhenDisabled", async () => {
    const user = userEvent.setup();
    const onDisabledClick = vi.fn();

    render(
      <div>
        <Button render={<a href="#export" />} variant="outline">
          Export link
        </Button>
        <Button disabled focusableWhenDisabled onClick={onDisabledClick}>
          Blocked action
        </Button>
      </div>,
    );

    const link = screen.getByRole("link", { name: "Export link" });
    expect(link).toHaveAttribute("data-slot", "button");
    expect(link).toHaveAttribute("data-variant", "outline");
    expect(link).toHaveAttribute("href", "#export");

    const blocked = screen.getByRole("button", { name: "Blocked action" });
    expect(blocked).toHaveAttribute("aria-disabled", "true");
    expect(blocked).toHaveAttribute("data-disabled", "");
    await user.click(blocked);
    expect(onDisabledClick).not.toHaveBeenCalled();
  });
});

describe("Badge", () => {
  it("composes with the render prop", () => {
    render(
      <Badge render={<a href="#tag" />} variant="secondary">
        MIDI
      </Badge>,
    );

    const link = screen.getByRole("link", { name: "MIDI" });
    expect(link).toHaveAttribute("data-slot", "badge");
    expect(link).toHaveAttribute("data-variant", "secondary");
  });
});
