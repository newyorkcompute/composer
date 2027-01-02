// @vitest-environment jsdom
import "../../../test/setup-react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { resetMusicProviderSelectionForTest } from "@/hooks/music-provider-selection";
import { mockComposerApi } from "../../../test/composer-api";
import { CodexSettingsSection } from "./CodexSettingsSection";

describe("CodexSettingsSection", () => {
  beforeEach(() => {
    resetMusicProviderSelectionForTest();
    window.composer = mockComposerApi({
      settings: {
        connectCodex: vi.fn().mockResolvedValue({ configured: true }),
        disconnectCodex: vi.fn().mockResolvedValue({ configured: false }),
      },
    });
  });

  it("connects and disconnects, and lets the model menu know", async () => {
    const onChange = vi.fn();
    render(<CodexSettingsSection onChange={onChange} />);
    await userEvent.click(await screen.findByRole("button", { name: "Connect" }));
    await userEvent.click(await screen.findByRole("button", { name: "Disconnect" }));
    expect(await screen.findByRole("button", { name: "Connect" })).toBeEnabled();
    expect(onChange).toHaveBeenCalledTimes(2);
  });

  it("says why it could not connect", async () => {
    vi.mocked(window.composer.settings.connectCodex).mockRejectedValue(
      new Error("Error invoking remote method 'settings:connect-codex': Error: Codex was not found on this computer."),
    );
    render(<CodexSettingsSection />);
    await userEvent.click(await screen.findByRole("button", { name: "Connect" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/^Codex was not found on this computer\.$/);
    expect(screen.getByRole("button", { name: "Connect" })).toBeEnabled();
  });
});
