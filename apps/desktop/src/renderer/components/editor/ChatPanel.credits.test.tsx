// @vitest-environment jsdom
import "../../../test/setup-react";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import type { CreditsStatus } from "../../../shared/credits";
import { mockComposerApi } from "../../../test/composer-api";
import { madeWith } from "@/lib/music/music-prices";
import { getCredits, setAiPayment, subscribeCredits } from "@/hooks/credits";
import { ChatPaymentError } from "@/lib/agent/ipc-transport";
import { ChatReplyStatus } from "./ChatReplyStatus";
import { CreditsButton } from "./CreditsButton";

describe("credits", () => {
  it("follows the balance, and prices Lyria in credits while they pay", async () => {
    let change = (_status: CreditsStatus) => {};
    const stop = vi.fn();
    window.composer = mockComposerApi({
      credits: {
        get: vi.fn().mockResolvedValue({ payment: "credits", credits: 800 }),
        setPayment: vi.fn(async (payment) => ({ payment, credits: 790 })),
        onChange: vi.fn((listener) => {
          change = listener;
          return stop;
        }),
      },
    });
    const listener = vi.fn();
    const unsubscribe = subscribeCredits(listener);
    await vi.waitFor(() => expect(getCredits()).toEqual({ payment: "credits", credits: 800 }));
    // Lyria may need no key any more.
    expect(window.composer.settings.getMusicProvider).toHaveBeenCalledOnce();
    expect(madeWith("lyria")).toBe("Google Lyria · 10 credits");
    expect(madeWith("elevenlabs", { lengthMs: 60_000 })).toContain("$");

    act(() => change({ payment: "credits", credits: 790 }));
    expect(getCredits()?.credits).toBe(790);
    expect(window.composer.settings.getMusicProvider).toHaveBeenCalledOnce();

    vi.mocked(window.composer.settings.getMusicProvider).mockResolvedValue({
      activeProviderId: "elevenlabs",
      configuredProviderIds: ["lyria", "elevenlabs"],
      newSongsOnlyIds: ["elevenlabs"],
    });
    act(() => change({ payment: "credits", credits: 790, elevenLabs: true }));
    await vi.waitFor(() =>
      expect(madeWith("elevenlabs", { lengthMs: 60_000 })).toBe("ElevenLabs · 15 credits"),
    );

    await setAiPayment("keys");
    expect(madeWith("elevenlabs", { lengthMs: 60_000 })).toContain("$");
    expect(madeWith("lyria")).toBe("Google Lyria · about $0.10");
    unsubscribe();
    expect(stop).toHaveBeenCalledOnce();
  });

  it("shows what is left, and hides when that is unknown", async () => {
    const { rerender } = render(<CreditsButton credits={1_240} />);
    await userEvent.click(screen.getByRole("button", { name: "Composer credits: 1,240 credits left" }));
    expect(await screen.findByText("1,240 credits left")).toBeVisible();
    rerender(<CreditsButton credits={null} />);
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("opens the account page when a reply needs more credits, and not for other failures", async () => {
    window.composer = mockComposerApi({});
    const status = (error: Error) => (
      <ChatReplyStatus connection="ok" error={error} onRetry={() => {}} onDismiss={() => {}} />
    );
    const { rerender } = render(status(new ChatPaymentError("You don't have enough credits for this.")));
    await userEvent.click(screen.getByRole("button", { name: "Open account page" }));
    expect(window.composer.account.openPage).toHaveBeenCalledOnce();
    expect(screen.getByRole("button", { name: "Retry" })).toBeVisible();

    rerender(status(new Error("The model could not answer.")));
    expect(screen.queryByRole("button", { name: "Open account page" })).toBeNull();
  });
});
