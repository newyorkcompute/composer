// @vitest-environment jsdom
import "../../../test/setup-react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetMusicProviderSelectionForTest } from "@/hooks/music-provider-selection";
import { GeminiSettingsSection } from "./GeminiSettingsSection";
import { mockComposerApi, STORED_KEY } from "../../../test/composer-api";

describe("GeminiSettingsSection", () => {
  beforeEach(() => {
    resetMusicProviderSelectionForTest();
    window.composer = mockComposerApi({
      settings: {
        getElevenLabs: vi.fn().mockResolvedValue(STORED_KEY),
        setGemini: vi.fn().mockResolvedValue(STORED_KEY),
        getMusicProvider: vi.fn().mockResolvedValue({
          activeProviderId: "elevenlabs",
          configuredProviderIds: ["elevenlabs"],
        }),
      },
    });
  });

  it("shows not configured when no key is present", async () => {
    render(<GeminiSettingsSection />);
    await userEvent.click(screen.getByRole("button", { name: "Google Gemini and Lyria" }));

    await waitFor(() => {
      expect(screen.getByText("No key")).toBeInTheDocument();
    });
    expect(screen.getByLabelText("API key")).toHaveAttribute(
      "placeholder",
      "Paste your Gemini API key",
    );
  });

  it("shows saved securely when a stored key is configured", async () => {
    vi.mocked(window.composer.settings.getGemini).mockResolvedValue({
      configured: true,
      source: "stored",
      secureStorageAvailable: true,
    });
    render(<GeminiSettingsSection />);
    await userEvent.click(screen.getByRole("button", { name: "Google Gemini and Lyria" }));

    await screen.findByText("Key saved");
    expect(
      screen.getByRole("button", { name: "Test connection" }),
    ).not.toBeDisabled();
  });

  it("saves, tests and removes a key, and shows why a step failed", async () => {
    const onKeyChange = vi.fn();
    const { settings } = window.composer;
    render(<GeminiSettingsSection onKeyChange={onKeyChange} />);
    await userEvent.click(screen.getByRole("button", { name: "Google Gemini and Lyria" }));
    await screen.findByText("No key");

    await userEvent.type(screen.getByLabelText("API key"), " gem-key ");
    await userEvent.click(screen.getByRole("button", { name: "Save key" }));
    expect(await screen.findByText(/API key saved/)).toBeInTheDocument();
    expect(settings.setGemini).toHaveBeenCalledWith("gem-key");
    expect(screen.getByLabelText("API key")).toHaveValue("");
    expect(onKeyChange).toHaveBeenCalledOnce();

    vi.mocked(settings.testGemini).mockRejectedValue(new Error("Gemini API returned HTTP 400."));
    await userEvent.click(screen.getByRole("button", { name: "Test connection" }));
    expect(await screen.findByText("Gemini API returned HTTP 400.")).toBeInTheDocument();

    vi.mocked(settings.removeGemini).mockResolvedValue({
      configured: false,
      source: "none",
      secureStorageAvailable: true,
    });
    await userEvent.click(screen.getByRole("button", { name: "Remove key" }));
    expect(await screen.findByText("Saved API key removed.")).toBeInTheDocument();
    expect(onKeyChange).toHaveBeenCalledTimes(2);
  });
});
