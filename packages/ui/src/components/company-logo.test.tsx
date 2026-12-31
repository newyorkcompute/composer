// @vitest-environment jsdom
import { render } from "@testing-library/react";
import { expect, it } from "vitest";

import { CompanyLogo } from "./company-logo";

it("draws a logo in the color of the text, except Google's, which keeps its own", () => {
  const { container, rerender } = render(<CompanyLogo company="anthropic" googleLogo="/google.svg" />);
  expect(container.querySelector("svg")).toHaveAttribute("fill", "currentColor");

  rerender(<CompanyLogo company="google" googleLogo="/google.svg" />);
  expect(container.querySelector("svg")).toBeNull();
  expect(container.querySelector("img")).toHaveAttribute("src", "/google.svg");
});

it("leaves the company's name to the text beside it", () => {
  const { container, rerender } = render(<CompanyLogo company="openai" googleLogo="/google.svg" />);
  expect(container.querySelector("svg")).toHaveAttribute("aria-hidden", "true");

  rerender(<CompanyLogo company="google" googleLogo="/google.svg" />);
  expect(container.querySelector("img")).toHaveAttribute("alt", "");
});
