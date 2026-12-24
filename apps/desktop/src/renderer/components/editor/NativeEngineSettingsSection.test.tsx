// @vitest-environment jsdom
import "../../../test/setup-react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";

const setNativeEngineEnabled = vi.hoisted(() => vi.fn());
vi.mock("@/lib/audio/audio-engine", () => ({ setNativeEngineEnabled }));

import { NativeEngineSettingsSection } from "./NativeEngineSettingsSection";

function renderSection(isAvailable: boolean) {
  const nativeEngine = {
    getSetting: vi.fn().mockResolvedValue({ isAvailable, isEnabled: false }),
    setEnabled: vi.fn(),
  };
  window.composer = { nativeEngine } as never;
  render(<NativeEngineSettingsSection />);
  return nativeEngine;
}

it("turns the engine on, now and for the next start", async () => {
  const { setEnabled } = renderSection(true);
  const checkbox = await screen.findByRole("checkbox", { name: "New audio engine (early test)" });
  expect(checkbox).not.toBeChecked();

  await userEvent.setup().click(checkbox);
  expect(checkbox).toBeChecked();
  expect(setEnabled).toHaveBeenCalledExactlyOnceWith(true);
  expect(setNativeEngineEnabled).toHaveBeenCalledExactlyOnceWith(true);
});

it("is hidden on a computer without the engine", async () => {
  const { getSetting } = renderSection(false);
  await waitFor(() => expect(getSetting).toHaveBeenCalled());
  expect(screen.queryByRole("checkbox")).toBeNull();
});
