// @vitest-environment jsdom
import "../../../test/setup-react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ComposerDesktopApi } from "../../../shared/ipc";
import { McpSettingsSection } from "./McpSettingsSection";

const status = vi.fn();

describe("McpSettingsSection", () => {
  beforeEach(() => {
    status.mockReset();
    status.mockResolvedValue({
      running: true,
      url: "http://127.0.0.1:47321/mcp",
      token: "local-token",
    });
    window.composer = {
      mcp: {
        status,
        setReady: vi.fn(),
        onToolCall: vi.fn(() => () => undefined),
        complete: vi.fn(),
      },
    } as unknown as ComposerDesktopApi;
  });

  it("shows the loopback endpoint and copies the client configuration", async () => {
    const user = userEvent.setup();
    const writeText = vi
      .spyOn(navigator.clipboard, "writeText")
      .mockResolvedValue(undefined);
    render(<McpSettingsSection />);

    expect(await screen.findByText("http://127.0.0.1:47321/mcp")).toBeInTheDocument();
    expect(
      (screen.getByLabelText("Client configuration") as HTMLTextAreaElement).value,
    ).toContain("Bearer local-token");

    await user.click(screen.getByRole("button", { name: "Copy configuration" }));
    expect(writeText).toHaveBeenCalledWith(
      expect.stringContaining("http://127.0.0.1:47321/mcp"),
    );
    expect(screen.getByRole("button", { name: "Copied" })).toBeInTheDocument();
  });
});
