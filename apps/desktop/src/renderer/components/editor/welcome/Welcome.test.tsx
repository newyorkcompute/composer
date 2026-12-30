// @vitest-environment jsdom
import "../../../../test/setup-react";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import type { ComposerAccountStatus } from "../../../../shared/composer-account";
import type { MenuCommand } from "../../../../shared/ipc";
import { mockComposerApi } from "../../../../test/composer-api";
import { Welcome } from "./Welcome";

const SIGNED_OUT = { isAvailable: true, email: null };

function setUp({ isDue = true, status = SIGNED_OUT as ComposerAccountStatus, isSongEmpty = true, offersChatGpt = false } = {}) {
  const accountListeners = new Set<(status: ComposerAccountStatus) => void>();
  const menuListeners = new Set<(command: MenuCommand) => void>();
  const signIn = vi.fn().mockResolvedValue(undefined);
  const finishWelcome = vi.fn().mockResolvedValue(undefined);
  window.composer = mockComposerApi({
    settings: { isWelcomeDue: async () => isDue, finishWelcome },
    account: {
      getStatus: async () => status,
      offersChatGpt: async () => offersChatGpt,
      signIn,
      onChange: (listener) => {
        accountListeners.add(listener);
        return () => accountListeners.delete(listener);
      },
    },
    app: {
      onMenuCommand: (listener) => {
        menuListeners.add(listener);
        return () => menuListeners.delete(listener);
      },
    },
  });
  const onFirstClose = vi.fn();
  render(<Welcome isSongEmpty={isSongEmpty} onFirstClose={onFirstClose} />);
  return {
    onFirstClose,
    signIn,
    finishWelcome,
    changeAccount: (next: ComposerAccountStatus) =>
      act(() => accountListeners.forEach((listener) => listener(next))),
    pickFromMenu: (command: MenuCommand) =>
      act(() => menuListeners.forEach((listener) => listener(command))),
  };
}

const dialog = () => screen.queryByRole("dialog", { name: "Welcome to Composer" });
/** Lets the answers about the first launch and the account arrive. */
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve)));

describe("Welcome", () => {
  it("shows on the first launch, until someone looks around", async () => {
    const { finishWelcome, onFirstClose, pickFromMenu } = setUp();
    expect(await screen.findByRole("button", { name: "Continue with Google" })).toHaveFocus();
    expect(finishWelcome).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole("button", { name: "Look around first" }));
    await waitFor(() => expect(dialog()).toBeNull());
    expect(finishWelcome).toHaveBeenCalledOnce();
    expect(onFirstClose).toHaveBeenCalledOnce();

    pickFromMenu("welcome");
    await userEvent.click(screen.getByRole("button", { name: "Look around first" }));
    expect(onFirstClose).toHaveBeenCalledOnce();
  });

  it.each([
    ["after it was closed once", { isDue: false }],
    ["over a song that Composer was opened with", { isSongEmpty: false }],
  ])("stays away %s, but opens from the menu", async (_, options) => {
    const { pickFromMenu } = setUp(options);
    await settle();
    expect(dialog()).toBeNull();
    pickFromMenu("welcome");
    expect(dialog()).toBeVisible();
  });

  it("waits for the browser, and closes by itself once signed in", async () => {
    const { signIn, finishWelcome, onFirstClose, changeAccount } = setUp();
    await userEvent.click(await screen.findByRole("button", { name: "Continue with Google" }));
    expect(signIn).toHaveBeenCalledOnce();
    expect(await screen.findByText(/Finish signing in with your browser/)).toBeVisible();
    expect(screen.getByRole("button", { name: "Open the browser again" })).toBeVisible();

    changeAccount({ isAvailable: true, email: "ana@example.com" });
    await waitFor(() => expect(dialog()).toBeNull());
    expect(finishWelcome).toHaveBeenCalledOnce();
    expect(onFirstClose).toHaveBeenCalledOnce();
  });

  it("offers ChatGPT too once the website does", async () => {
    const { signIn } = setUp({ offersChatGpt: true });
    await userEvent.click(await screen.findByRole("button", { name: "Continue with ChatGPT" }));
    expect(signIn).toHaveBeenCalledOnce();
    expect(await screen.findByRole("button", { name: "Open the browser again" })).toBeVisible();
    expect(screen.queryByRole("button", { name: /Continue with/ })).toBeNull();
  });

  it.each([
    ["in a build without a server", { isAvailable: false, email: null }],
    ["to someone who is signed in", { isAvailable: true, email: "ana@example.com" }],
  ])("doesn't ask to sign in %s", async (_, status) => {
    setUp({ status });
    expect(await screen.findByRole("button", { name: "Get started" })).toBeVisible();
    expect(screen.queryByRole("button", { name: /Continue with/ })).toBeNull();
  });

  it("goes to a step of the film, and pauses", async () => {
    setUp();
    const last = await screen.findByRole("button", { name: "Change only some bars" });
    await userEvent.click(last);
    await waitFor(() => expect(last).toHaveAttribute("aria-current", "step"));
    await userEvent.click(screen.getByRole("button", { name: "Pause the animation" }));
    expect(screen.getByRole("button", { name: "Play the animation" })).toBeVisible();
  });

  it("with reduced motion, stays where someone paused it", async () => {
    vi.spyOn(window, "matchMedia").mockImplementation(
      (query) => Object.assign(new EventTarget(), { matches: true, media: query }) as MediaQueryList,
    );
    setUp();
    const last = await screen.findByRole("button", { name: "Change only some bars" });
    expect(last).toHaveAttribute("aria-current", "step");
    await userEvent.click(screen.getByRole("button", { name: "Play the animation" }));
    const middle = screen.getByRole("button", { name: "Ask for the parts" });
    await userEvent.click(middle);
    await waitFor(() => expect(middle).toHaveAttribute("aria-current", "step"));
    await userEvent.click(screen.getByRole("button", { name: "Pause the animation" }));
    await act(() => new Promise((resolve) => requestAnimationFrame(resolve)));
    expect(middle).toHaveAttribute("aria-current", "step");
  });
});
