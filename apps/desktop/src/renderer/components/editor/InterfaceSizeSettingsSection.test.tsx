// @vitest-environment jsdom
import "../../../test/setup-react";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { InterfaceSizeSettingsSection } from "./InterfaceSizeSettingsSection";

const getInterfaceSize = vi.fn();
const setInterfaceSize = vi.fn();

describe("InterfaceSizeSettingsSection", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    getInterfaceSize.mockResolvedValue(110);
    window.composer = { settings: { getInterfaceSize, setInterfaceSize } } as never;
  });

  it("shows the current size and changes it", async () => {
    const user = userEvent.setup();
    render(<InterfaceSizeSettingsSection />);
    const picker = screen.getByRole("combobox", { name: "Interface size" });
    await vi.waitFor(() => expect(picker).toHaveTextContent("110%"));

    await user.click(picker);
    await user.click(await screen.findByRole("option", { name: "125%" }));
    expect(setInterfaceSize).toHaveBeenCalledExactlyOnceWith(125);
    expect(picker).toHaveTextContent("125%");
  });

  it("follows a change made from the View menu", async () => {
    render(<InterfaceSizeSettingsSection />);
    const picker = screen.getByRole("combobox", { name: "Interface size" });
    await vi.waitFor(() => expect(picker).toHaveTextContent("110%"));

    getInterfaceSize.mockResolvedValue(90);
    act(() => void window.dispatchEvent(new Event("resize")));
    await vi.waitFor(() => expect(picker).toHaveTextContent("90%"));
  });
});
