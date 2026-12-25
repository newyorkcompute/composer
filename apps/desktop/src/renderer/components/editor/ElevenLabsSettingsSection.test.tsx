// @vitest-environment jsdom
import "../../../test/setup-react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ElevenLabsSettingsSection } from "./ElevenLabsSettingsSection";
import { mockComposerApi, STORED_KEY } from "../../../test/composer-api";

describe("ElevenLabsSettingsSection", () => {
  beforeEach(() => {
    window.composer = mockComposerApi({
      settings: { setElevenLabs: vi.fn().mockResolvedValue(STORED_KEY) },
    });
  });

  it("shows not configured when no key is present", async () => {
    render(<ElevenLabsSettingsSection />);
    await userEvent.click(screen.getByRole("button", { name: "ElevenLabs" }));

    await waitFor(() => {
      expect(screen.getByText("No key")).toBeInTheDocument();
    });
    expect(screen.getByLabelText("API key")).toHaveAttribute(
      "placeholder",
      "Paste your ElevenLabs API key",
    );
  });

  it("shows saved securely when a stored key is configured", async () => {
    vi.mocked(window.composer.settings.getElevenLabs).mockResolvedValue({
      configured: true,
      source: "stored",
      secureStorageAvailable: true,
    });
    render(<ElevenLabsSettingsSection />);
    await userEvent.click(screen.getByRole("button", { name: "ElevenLabs" }));

    await screen.findByText("Key saved");
    expect(
      screen.getByRole("button", { name: "Test with 3s generation" }),
    ).not.toBeDisabled();
  });
});