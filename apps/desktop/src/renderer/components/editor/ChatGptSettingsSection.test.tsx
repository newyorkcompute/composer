// @vitest-environment jsdom
import "../../../test/setup-react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";

import { mockComposerApi } from "../../../test/composer-api";
import type { ChatGptStatus } from "../../../shared/chatgpt";
import { ChatGptSettingsSection } from "./ChatGptSettingsSection";

const SIGNED_IN: ChatGptStatus = { isAvailable: true, email: "ana@example.com", previousEmail: null };

const button = (name: string) => screen.findByRole("button", { name });

it("signs in, and then leads to what the plan has left", async () => {
  const signIn = vi.fn().mockResolvedValue(SIGNED_IN);
  window.composer = mockComposerApi({ chatGpt: { signIn } });
  render(<ChatGptSettingsSection />);
  await button("Continue with ChatGPT");
  expect(screen.queryByRole("button", { name: "Use another account" })).toBeNull();
  await userEvent.click(await button("Continue with ChatGPT"));
  expect(signIn).toHaveBeenCalledWith({ asSomeoneElse: false });
  await screen.findByText(/Signed in as ana@example.com/);
  await userEvent.click(await button("Manage usage"));
  expect(window.composer.chatGpt.openUsage).toHaveBeenCalled();
});

it("can be cancelled while the browser is open, and says why nothing happened", async () => {
  const waiting = Promise.withResolvers<ChatGptStatus>();
  window.composer = mockComposerApi({
    chatGpt: {
      signIn: () => waiting.promise,
      cancelSignIn: async () => waiting.reject(new Error("Signing in to ChatGPT was cancelled.")),
    },
  });
  render(<ChatGptSettingsSection />);
  await userEvent.click(await button("Continue with ChatGPT"));
  await userEvent.click(await button("Cancel"));
  expect((await screen.findByRole("alert")).textContent).toContain("cancelled");
  await button("Continue with ChatGPT");
});

it("offers another account to someone who signed in before", async () => {
  const signIn = vi.fn().mockResolvedValue(SIGNED_IN);
  window.composer = mockComposerApi({
    chatGpt: {
      getStatus: async () => ({ isAvailable: true, email: null, previousEmail: "ana@example.com" }),
      signIn,
    },
  });
  render(<ChatGptSettingsSection />);
  await userEvent.click(await button("Use another account"));
  expect(signIn).toHaveBeenCalledWith({ asSomeoneElse: true });
});
