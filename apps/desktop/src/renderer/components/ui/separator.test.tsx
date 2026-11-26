// @vitest-environment jsdom
import "../../../test/setup-react";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Separator } from "./separator";

describe("Separator", () => {
  it("renders a decorative horizontal separator by default", () => {
    const { container } = render(<Separator />);
    const el = container.querySelector('[data-slot="separator"]');
    expect(el).toHaveAttribute("role", "none");
    expect(el).toHaveAttribute("data-orientation", "horizontal");
  });

  it("exposes separator role and vertical orientation when non-decorative", () => {
    render(<Separator decorative={false} orientation="vertical" />);
    const el = screen.getByRole("separator");
    expect(el).toHaveAttribute("aria-orientation", "vertical");
    expect(el).toHaveAttribute("data-orientation", "vertical");
  });
});
