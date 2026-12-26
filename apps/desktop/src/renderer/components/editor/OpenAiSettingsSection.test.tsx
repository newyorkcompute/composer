// @vitest-environment jsdom
import "../../../test/setup-react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { DEFAULT_OPENAI_BASE_URL } from "../../../shared/openai-settings";
import { DEFAULT_OPENAI_MODEL } from "@composer/assistant/chat-models";
import { OpenAiSettingsSection } from "./OpenAiSettingsSection";
import { mockComposerApi, NO_KEY, STORED_KEY } from "../../../test/composer-api";

const DEFAULT_ENDPOINT = {
  baseURL: DEFAULT_OPENAI_BASE_URL,
  model: DEFAULT_OPENAI_MODEL,
  customBaseUrl: false,
};

describe("OpenAiSettingsSection", () => {
  beforeEach(() => {
    window.composer = mockComposerApi({
      settings: {
        getOpenAi: vi.fn().mockResolvedValue({ ...NO_KEY, ...DEFAULT_ENDPOINT }),
        setOpenAi: vi.fn().mockResolvedValue({ ...STORED_KEY, ...DEFAULT_ENDPOINT }),
        removeOpenAi: vi.fn().mockResolvedValue({ ...NO_KEY, ...DEFAULT_ENDPOINT }),
        testOpenAi: vi.fn().mockResolvedValue({ ok: true }),
      },
    });
  });

  it("loads status without displaying a stored key", async () => {
    render(<OpenAiSettingsSection />);
    await userEvent.click(screen.getByRole("button", { name: "OpenAI" }));

    await waitFor(() => {
      expect(screen.getByText("No key")).toBeInTheDocument();
    });
    expect(screen.queryByDisplayValue(/sk-/)).not.toBeInTheDocument();
  });

  it("does not notify configured change on initial load", async () => {
    const onChange = vi.fn();
    render(<OpenAiSettingsSection onKeyChange={onChange} />);
    await userEvent.click(screen.getByRole("button", { name: "OpenAI" }));

    await screen.findByText("No key");
    expect(onChange).not.toHaveBeenCalled();
    expect(window.composer.settings.getOpenAi).toHaveBeenCalledTimes(1);
  });

  it("hydrates optional fields from status", async () => {
    vi.mocked(window.composer.settings.getOpenAi).mockResolvedValue({
      configured: true,
      source: "stored",
      secureStorageAvailable: true,
      baseURL: "https://proxy.example.com/v1",
      model: "stored-model",
      customBaseUrl: true,
    });
    render(<OpenAiSettingsSection />);
    await userEvent.click(screen.getByRole("button", { name: "OpenAI" }));

    await screen.findByText("Key saved");
    expect(screen.getByLabelText("Base URL (optional)")).toHaveValue(
      "https://proxy.example.com/v1",
    );
    expect(screen.getByLabelText("Model (optional)")).toHaveValue(
      "stored-model",
    );
  });

  it("saves a key and clears the input afterward", async () => {
    const user = userEvent.setup();
    render(<OpenAiSettingsSection />);
    await userEvent.click(screen.getByRole("button", { name: "OpenAI" }));
    await screen.findByText("No key");

    await user.type(screen.getByLabelText("API key"), "sk-test-key");
    await user.click(screen.getByRole("button", { name: "Save key" }));

    await waitFor(() => {
      expect(window.composer.settings.setOpenAi).toHaveBeenCalledWith({
        apiKey: "sk-test-key",
        baseURL: DEFAULT_OPENAI_BASE_URL,
        model: DEFAULT_OPENAI_MODEL,
      });
    });
    expect(screen.getByLabelText("API key")).toHaveValue("");
    expect(screen.queryByDisplayValue("sk-test-key")).not.toBeInTheDocument();
  });

  it("preserves custom endpoint and model when only the key is entered", async () => {
    vi.mocked(window.composer.settings.getOpenAi).mockResolvedValue({
      configured: true,
      source: "stored",
      secureStorageAvailable: true,
      baseURL: "https://proxy.example.com/v1",
      model: "stored-model",
      customBaseUrl: true,
    });
    const user = userEvent.setup();
    render(<OpenAiSettingsSection />);
    await userEvent.click(screen.getByRole("button", { name: "OpenAI" }));
    await screen.findByText("Key saved");

    await user.clear(screen.getByLabelText("Base URL (optional)"));
    await user.clear(screen.getByLabelText("Model (optional)"));
    await user.type(screen.getByLabelText("API key"), "sk-rotated");
    await user.click(screen.getByRole("button", { name: "Save key" }));

    await waitFor(() => {
      expect(window.composer.settings.setOpenAi).toHaveBeenCalledWith({
        apiKey: "sk-rotated",
      });
    });
  });

  it("notifies configured change only after a successful save changes source", async () => {
    const onChange = vi.fn();
    const user = userEvent.setup();
    render(<OpenAiSettingsSection onKeyChange={onChange} />);
    await userEvent.click(screen.getByRole("button", { name: "OpenAI" }));
    await screen.findByText("No key");

    await user.type(screen.getByLabelText("API key"), "sk-test-key");
    await user.click(screen.getByRole("button", { name: "Save key" }));

    await waitFor(() => {
      expect(onChange).toHaveBeenCalled();
    });
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it("hydrates env fallback after remove and shows the remove message", async () => {
    vi.mocked(window.composer.settings.getOpenAi).mockResolvedValue({
      configured: true,
      source: "stored",
      secureStorageAvailable: true,
      baseURL: "https://proxy.example.com/v1",
      model: "stored-model",
      customBaseUrl: true,
    });
    vi.mocked(window.composer.settings.removeOpenAi).mockResolvedValue({
      configured: true,
      source: "environment",
      secureStorageAvailable: true,
      baseURL: "https://env.example.com/v1",
      model: "env-model",
      customBaseUrl: true,
    });
    const user = userEvent.setup();
    render(<OpenAiSettingsSection />);
    await userEvent.click(screen.getByRole("button", { name: "OpenAI" }));
    await screen.findByText("Key saved");

    await user.click(screen.getByRole("button", { name: "Remove key" }));

    await waitFor(() => {
      expect(
        screen.getByText(
          "Saved key removed. Composer is using the development .env key.",
        ),
      ).toBeInTheDocument();
    });
    expect(screen.getByLabelText("Base URL (optional)")).toHaveValue(
      "https://env.example.com/v1",
    );
    expect(screen.getByLabelText("Model (optional)")).toHaveValue("env-model");
  });

  it("shows secure storage unavailable guidance", async () => {
    vi.mocked(window.composer.settings.getOpenAi).mockResolvedValue({
      configured: false,
      source: "none",
      secureStorageAvailable: false,
      baseURL: DEFAULT_OPENAI_BASE_URL,
      model: DEFAULT_OPENAI_MODEL,
      customBaseUrl: false,
    });
    render(<OpenAiSettingsSection />);
    await userEvent.click(screen.getByRole("button", { name: "OpenAI" }));

    await screen.findByText(/Secure operating-system storage is unavailable/i);
    expect(screen.getByRole("button", { name: "Save key" })).toBeDisabled();
  });

  it("surfaces safe errors from test connection", async () => {
    vi.mocked(window.composer.settings.getOpenAi).mockResolvedValue({
      configured: true,
      source: "stored",
      secureStorageAvailable: true,
      baseURL: DEFAULT_OPENAI_BASE_URL,
      model: DEFAULT_OPENAI_MODEL,
      customBaseUrl: false,
    });
    vi.mocked(window.composer.settings.testOpenAi).mockRejectedValue(
      new Error("OpenAI rejected the API key."),
    );
    const user = userEvent.setup();
    render(<OpenAiSettingsSection />);
    await userEvent.click(screen.getByRole("button", { name: "OpenAI" }));
    await screen.findByText("Key saved");

    await user.click(screen.getByRole("button", { name: "Test connection" }));

    await waitFor(() => {
      expect(
        screen.getByText("OpenAI rejected the API key."),
      ).toBeInTheDocument();
    });
  });

  it("surfaces save errors in live feedback", async () => {
    vi.mocked(window.composer.settings.setOpenAi).mockRejectedValue(
      new Error("Could not save API key."),
    );
    const user = userEvent.setup();
    render(<OpenAiSettingsSection />);
    await userEvent.click(screen.getByRole("button", { name: "OpenAI" }));
    await screen.findByText("No key");

    await user.type(screen.getByLabelText("API key"), "sk-test-key");
    await user.click(screen.getByRole("button", { name: "Save key" }));

    await waitFor(() => {
      expect(screen.getByText("Could not save API key.")).toBeInTheDocument();
    });
    expect(screen.getByRole("status")).toHaveTextContent("Could not save API key.");
  });
});
