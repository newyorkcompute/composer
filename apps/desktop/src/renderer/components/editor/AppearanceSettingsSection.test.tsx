// @vitest-environment jsdom
import "../../../test/setup-react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";

import { AppearanceSettingsSection } from "./AppearanceSettingsSection";

it("shows the current appearance and changes it", async () => {
  const getAppearance = vi.fn().mockResolvedValue("system");
  const setAppearance = vi.fn();
  window.composer = { settings: { getAppearance, setAppearance } } as never;
  const user = userEvent.setup();
  render(<AppearanceSettingsSection />);
  const picker = screen.getByRole("combobox", { name: "Appearance" });
  await vi.waitFor(() => expect(picker).toHaveTextContent("Match system"));

  await user.click(picker);
  await user.click(await screen.findByRole("option", { name: "Light" }));
  expect(setAppearance).toHaveBeenCalledExactlyOnceWith("light");
  expect(picker).toHaveTextContent("Light");
});
