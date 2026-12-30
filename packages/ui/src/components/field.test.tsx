// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";

import { Field, FieldHint, FieldLabel, FieldProblem } from "./field";
import { Input } from "./input";

function EmailField({ problem }: { problem?: string }) {
  return (
    <Field invalid={problem ? true : undefined}>
      <FieldLabel>Email</FieldLabel>
      <Input />
      <FieldHint>Only for a reply.</FieldHint>
      <FieldProblem>{problem}</FieldProblem>
    </Field>
  );
}

it("names a control, and describes it with its hint and what is wrong", () => {
  const { rerender } = render(<EmailField />);
  const input = screen.getByRole("textbox", { name: "Email" });
  expect(input).toHaveAccessibleDescription("Only for a reply.");
  expect(input).not.toBeInvalid();

  rerender(<EmailField problem="Enter an email address." />);
  expect(input).toBeInvalid();
  expect(input).toHaveAccessibleDescription("Only for a reply. Enter an email address.");
});
