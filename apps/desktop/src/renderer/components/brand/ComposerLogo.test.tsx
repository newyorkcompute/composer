// @vitest-environment jsdom
import "../../../test/setup-react";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ComposerLogo } from "./ComposerLogo";

describe("ComposerLogo", () => {
  it("renders as decorative when no label is provided", () => {
    const { container } = render(<ComposerLogo />);
    const svg = container.querySelector("svg");

    expect(svg).toHaveAttribute("aria-hidden", "true");
    expect(svg).not.toHaveAttribute("role");
    expect(svg).not.toHaveAttribute("aria-label");
  });

  it("renders as a labeled image when label is provided", () => {
    render(<ComposerLogo label="Composer" />);
    expect(screen.getByRole("img", { name: "Composer" })).toBeInTheDocument();
  });

  it("uses the requested size", () => {
    const { container } = render(<ComposerLogo size={32} />);
    const svg = container.querySelector("svg");

    expect(svg).toHaveAttribute("width", "32");
    expect(svg).toHaveAttribute("height", "32");
  });
});
