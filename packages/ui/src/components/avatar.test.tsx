// @vitest-environment jsdom
import { fireEvent, render } from "@testing-library/react";
import { expect, it } from "vitest";
import { Avatar } from "./avatar";

it("shows the first letter without a picture, and when the picture doesn't load", () => {
  const { container, rerender } = render(<Avatar name="ana@example.com" />);
  expect(container).toHaveTextContent(/^a$/);

  rerender(<Avatar name="ana@example.com" picture="https://pictures.test/ana" />);
  const picture = container.querySelector("img")!;
  expect(picture).toHaveAttribute("src", "https://pictures.test/ana");
  expect(container).toHaveTextContent(/^$/);

  fireEvent.error(picture);
  expect(container).toHaveTextContent(/^a$/);
});
