// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { Input } from "./input";
import { ScrollArea } from "./scroll-area";
import { Textarea } from "./textarea";

describe("text fields", () => {
  it("has a size for web pages, and lets the caller's classes win", () => {
    render(<Input aria-label="Email" type="email" size="xl" className="px-6" />);
    const input = screen.getByRole("textbox", { name: "Email" });
    expect(input).toHaveClass("h-12", "px-6");
    expect(input).not.toHaveClass("h-8");
    expect(input).not.toHaveClass("px-4");
    // `size` is Composer's own, not the number of characters.
    expect(input).not.toHaveAttribute("size");
  });

  it("leaves the border to the box around a bare text area", () => {
    render(<Textarea aria-label="Message" bare mono />);
    const textarea = screen.getByRole("textbox", { name: "Message" });
    expect(textarea).toHaveClass("border-0", "font-mono");
    expect(textarea).not.toHaveClass("border");
  });
});

describe("ScrollArea", () => {
  it("shows what is inside it", () => {
    render(<ScrollArea className="h-20">Sounds</ScrollArea>);
    expect(screen.getByText("Sounds")).toBeInTheDocument();
  });
});
