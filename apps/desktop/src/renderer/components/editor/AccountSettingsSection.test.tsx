// @vitest-environment jsdom
import "../../../test/setup-react";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";

import type { ComposerAccountStatus } from "../../../shared/composer-account";
import { AccountSettingsSection } from "./AccountSettingsSection";

function renderSection(status: ComposerAccountStatus) {
  let report: (status: ComposerAccountStatus) => void = () => {};
  let reportDeclined = () => {};
  const account = {
    getStatus: vi.fn().mockResolvedValue(status),
    signIn: vi.fn().mockResolvedValue(undefined),
    signOut: vi.fn().mockResolvedValue(undefined),
    onChange: (listener: typeof report) => {
      report = listener;
      return () => {};
    },
    onSignInDeclined: (listener: () => void) => {
      reportDeclined = listener;
      return () => {};
    },
  };
  window.composer = { account } as never;
  render(<AccountSettingsSection />);
  return {
    account,
    change: (next: ComposerAccountStatus) => act(() => report(next)),
    decline: () => act(() => reportDeclined()),
  };
}

it("waits for the browser, then shows who is signed in", async () => {
  const { account, change } = renderSection({ isAvailable: true, email: null });
  await userEvent.setup().click(await screen.findByRole("button", { name: "Sign in" }));
  expect(screen.getByText(/Finish signing in with your browser/)).toBeVisible();

  change({ isAvailable: true, email: "ana@example.com" });
  expect(screen.getByText("ana@example.com")).toBeVisible();
  await userEvent.setup().click(screen.getByRole("button", { name: "Sign out" }));
  expect(account.signOut).toHaveBeenCalledOnce();
});

it("says so when someone declined in the browser, but only where they started", async () => {
  const { decline } = renderSection({ isAvailable: true, email: null });
  const signIn = await screen.findByRole("button", { name: "Sign in" });
  decline();
  expect(screen.queryByRole("alert")).toBeNull();

  await userEvent.setup().click(signIn);
  decline();
  expect(screen.getByRole("alert")).toHaveTextContent(/declined in your browser/);
  expect(screen.queryByText(/Finish signing in/)).toBeNull();
  expect(screen.getByRole("button", { name: "Sign in" })).toBeVisible();
});

it("says so when the server can't be reached", async () => {
  const { account } = renderSection({ isAvailable: true, email: null });
  account.signIn.mockRejectedValue(new Error("offline"));
  await userEvent.setup().click(await screen.findByRole("button", { name: "Sign in" }));
  expect(await screen.findByRole("alert")).toHaveTextContent(/couldn’t reach its server/);
});

it("is hidden in a build without a server", async () => {
  const { account } = renderSection({ isAvailable: false, email: null });
  await waitFor(() => expect(account.getStatus).toHaveBeenCalled());
  expect(screen.queryByText("Composer account")).toBeNull();
});
