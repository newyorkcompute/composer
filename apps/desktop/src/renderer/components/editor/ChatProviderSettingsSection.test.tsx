// @vitest-environment jsdom
import "../../../test/setup-react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ChatProviderSettingsSection } from "./ChatProviderSettingsSection";

const status = vi.fn();
const setChatProvider = vi.fn();
const onChange = vi.fn();

const provider = (name: string) => screen.getByRole("button", { name });

describe("ChatProviderSettingsSection", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    status.mockResolvedValue({ providerId: "openai", configured: true });
    window.composer = {
      agent: { status },
      settings: { setChatProvider },
    } as unknown as typeof window.composer;
  });

  it("switches provider and says when its key is missing", async () => {
    setChatProvider.mockResolvedValue({ providerId: "gemini", configured: false });
    render(<ChatProviderSettingsSection refreshToken={0} onChange={onChange} />);
    await waitFor(() =>
      expect(provider("OpenAI")).toHaveAttribute("aria-pressed", "true"),
    );

    await userEvent.click(provider("Gemini"));

    expect(setChatProvider).toHaveBeenCalledWith("gemini");
    expect(provider("Gemini")).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("status")).toHaveTextContent("Add your Gemini API key");
    expect(onChange).toHaveBeenCalledOnce();
  });

  it("keeps the old provider when the change fails", async () => {
    setChatProvider.mockRejectedValue(new Error("disk full"));
    render(<ChatProviderSettingsSection refreshToken={0} onChange={onChange} />);
    await waitFor(() =>
      expect(provider("OpenAI")).toHaveAttribute("aria-pressed", "true"),
    );

    await userEvent.click(provider("Gemini"));

    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(provider("OpenAI")).toHaveAttribute("aria-pressed", "true");
    expect(onChange).not.toHaveBeenCalled();
  });

  it("checks again when a key changes", async () => {
    const { rerender } = render(
      <ChatProviderSettingsSection refreshToken={0} onChange={onChange} />,
    );
    status.mockResolvedValue({ providerId: "gemini", configured: true });
    rerender(<ChatProviderSettingsSection refreshToken={1} onChange={onChange} />);
    await waitFor(() =>
      expect(provider("Gemini")).toHaveAttribute("aria-pressed", "true"),
    );
  });
});
