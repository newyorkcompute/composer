// @vitest-environment jsdom
import "../../../test/setup-react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";

import { ReportsSettingsSection } from "./ReportsSettingsSection";

it("shows whether reports are on and turns them off", async () => {
  const setEnabled = vi.fn(async () => undefined);
  window.composer = { reports: { isEnabled: async () => true, setEnabled } } as never;
  render(<ReportsSettingsSection />);
  const box = await screen.findByRole("checkbox", { name: "Share crash reports and usage counts" });
  expect(box).toBeChecked();

  await userEvent.click(box);
  expect(setEnabled).toHaveBeenCalledExactlyOnceWith(false);
  expect(box).not.toBeChecked();
});

it("says so when the choice could not be saved", async () => {
  const setEnabled = vi.fn().mockRejectedValueOnce(new Error("disk full")).mockResolvedValueOnce(undefined);
  window.composer = { reports: { isEnabled: async () => true, setEnabled } } as never;
  render(<ReportsSettingsSection />);
  const box = await screen.findByRole("checkbox");

  await userEvent.click(box);
  expect(await screen.findByRole("alert")).toHaveTextContent("Could not save");
  expect(box).not.toBeChecked();

  await userEvent.click(box);
  await vi.waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
});
