// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import {
  Accordion,
  AccordionHeader,
  AccordionItem,
  AccordionPanel,
  AccordionTrigger,
} from "./accordion";

describe("Accordion", () => {
  it("opens one part in place of the other, and keeps the open one open", () => {
    render(
      <Accordion collapsible={false} defaultValue={["bass"]}>
        {["bass", "drums"].map((part) => (
          <AccordionItem key={part} value={part}>
            <AccordionHeader>
              <AccordionTrigger>{part}</AccordionTrigger>
            </AccordionHeader>
            <AccordionPanel>About the {part}</AccordionPanel>
          </AccordionItem>
        ))}
      </Accordion>,
    );
    const drums = screen.getByRole("button", { name: "drums" });
    expect(screen.getByText("About the bass")).toBeVisible();

    fireEvent.click(drums);
    expect(drums).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("About the drums")).toBeVisible();
    expect(screen.queryByText("About the bass")).toBeNull();

    fireEvent.click(drums);
    expect(screen.getByText("About the drums")).toBeVisible();
  });
});
