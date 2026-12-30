// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { Toaster, toast } from "./toast";

afterEach(() => {
  toast.dismiss();
  cleanup();
});

it("shows a message until it is closed", async () => {
  render(<Toaster />);
  act(() => {
    toast.success("Saved", { description: "In your songs", duration: Infinity });
  });

  await waitFor(() => expect(document.querySelector('[data-slot="toast"]')).not.toBeNull());
  expect(document.querySelector('[data-slot="toast"]')?.textContent).toContain("In your songs");

  fireEvent.click(screen.getByRole("button", { name: "Close notification", hidden: true }));
  await waitFor(() => expect(document.querySelector('[data-slot="toast"]')).toBeNull());
});
