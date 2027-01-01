// @vitest-environment jsdom
import "../../../test/setup-react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { OtherAppsStatus } from "../../../shared/mcp";
import { mockComposerApi } from "../../../test/composer-api";
import { McpSettingsSection } from "./McpSettingsSection";

const URL = "http://127.0.0.1:47321/mcp";

describe("McpSettingsSection", () => {
  let status: OtherAppsStatus;
  const setAllowed = vi.fn(async (isAllowed: boolean) => {
    status = { isAllowed, isSaved: true, url: isAllowed ? URL : null };
    return status;
  });

  beforeEach(() => {
    setAllowed.mockClear();
    status = { isAllowed: true, isSaved: true, url: URL };
    window.composer = mockComposerApi({ mcp: { status: async () => status, setAllowed } });
  });

  const findSwitch = () => screen.findByRole("switch", { name: "Let other apps use the open song" });

  it("shows the loopback endpoint and copies the client configuration", async () => {
    const user = userEvent.setup();
    const writeText = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue(undefined);
    render(<McpSettingsSection />);

    expect(await screen.findByText(URL)).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Client configuration" })).toHaveDisplayValue(new RegExp(URL));

    await user.click(screen.getByRole("button", { name: "Copy configuration" }));
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining(URL));
    expect(await screen.findByRole("button", { name: "Copied" })).toBeInTheDocument();
  });

  it("turns other apps off and on again", async () => {
    render(<McpSettingsSection />);
    await userEvent.click(await findSwitch());
    await vi.waitFor(async () => expect(await findSwitch()).not.toBeChecked());
    expect(screen.queryByText(URL)).toBeNull();
    expect(screen.queryByRole("button", { name: "Copy configuration" })).toBeNull();

    await userEvent.click(await findSwitch());
    expect(await screen.findByText(URL)).toBeInTheDocument();
    expect(setAllowed.mock.calls).toEqual([[false], [true]]);
  });

  it("says so when the choice could not be saved, and shows what holds for now", async () => {
    setAllowed.mockResolvedValueOnce({ isAllowed: false, isSaved: false, url: null });
    render(<McpSettingsSection />);
    await userEvent.click(await findSwitch());
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not save");
    await vi.waitFor(async () => expect(await findSwitch()).not.toBeChecked());
  });

  it("follows a change that was made in another window", async () => {
    render(<McpSettingsSection />);
    expect(await findSwitch()).toBeChecked();
    status = { isAllowed: false, isSaved: true, url: null };
    window.dispatchEvent(new Event("focus"));
    await vi.waitFor(async () => expect(await findSwitch()).not.toBeChecked());
  });

  it("says so when other apps are allowed but can't connect", async () => {
    status = { isAllowed: true, isSaved: true, url: null };
    render(<McpSettingsSection />);
    expect(await screen.findByRole("alert")).toHaveTextContent("can’t connect");
  });
});
