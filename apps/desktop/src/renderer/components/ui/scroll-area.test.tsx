// @vitest-environment jsdom
import "../../../test/setup-react";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ScrollArea, ScrollBar } from "./scroll-area";

describe("ScrollArea", () => {
  it("renders UI SDK scroll-area structure with children and default vertical scrollbar", () => {
    const { container } = render(
      <ScrollArea className="custom-scroll-area">
        <ul>
          <li>Loop A</li>
          <li>Loop B</li>
        </ul>
      </ScrollArea>,
    );

    expect(screen.getByText("Loop A")).toBeInTheDocument();
    expect(screen.getByText("Loop B")).toBeInTheDocument();

    const root = container.querySelector('[data-slot="scroll-area"]');
    expect(root).toHaveClass("custom-scroll-area");
    expect(
      container.querySelector('[data-slot="scroll-area-viewport"]'),
    ).toBeInTheDocument();
    expect(
      container.querySelector('[data-slot="scroll-area-content"]'),
    ).toBeInTheDocument();

    const scrollbar = container.querySelector(
      '[data-slot="scroll-area-scrollbar"]',
    );
    expect(scrollbar).toHaveAttribute("data-orientation", "vertical");
    expect(
      container.querySelector('[data-slot="scroll-area-thumb"]'),
    ).toBeInTheDocument();
    expect(
      container.querySelector('[data-slot="scroll-area-corner"]'),
    ).toBeInTheDocument();
  });

  it("supports an explicit horizontal ScrollBar", () => {
    const { container } = render(
      <ScrollArea>
        <div>Wide timeline content</div>
        <ScrollBar orientation="horizontal" />
      </ScrollArea>,
    );

    const scrollbars = container.querySelectorAll(
      '[data-slot="scroll-area-scrollbar"]',
    );
    expect(scrollbars).toHaveLength(2);
    expect(scrollbars[0]).toHaveAttribute("data-orientation", "horizontal");
    expect(scrollbars[1]).toHaveAttribute("data-orientation", "vertical");
  });
});
