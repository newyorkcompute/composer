// @vitest-environment jsdom
import "../../../test/setup-react";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";

import type { ComposerAccountStatus } from "../../../shared/composer-account";
import { mockComposerApi } from "../../../test/composer-api";
import { useProfile } from "@/hooks/useProfile";
import { ProfileMenu } from "./ProfileMenu";

const onOpenSettings = vi.fn();
const onShowNews = vi.fn();
const onSendFeedback = vi.fn();

function Harness() {
  const profile = useProfile();
  return (
    <ProfileMenu
      profile={profile}
      onOpenSettings={onOpenSettings}
      onShowNews={onShowNews}
      onSendFeedback={onSendFeedback}
    />
  );
}

/** Renders the menu, and returns the way to change who is signed in. */
function renderMenu(
  account: Partial<Window["composer"]["account"]>,
  credits: Partial<Window["composer"]["credits"]> = {},
) {
  let report: (status: ComposerAccountStatus) => void = () => undefined;
  window.composer = mockComposerApi({
    account: {
      ...account,
      // Only what the test reports counts.
      getStatus: () => new Promise(() => undefined),
      onChange: (listener) => {
        report = listener;
        return () => undefined;
      },
    },
    credits,
  });
  const { container } = render(<Harness />);
  return {
    container,
    signInAs: (email: string | null, name?: string) =>
      act(async () => report({ isAvailable: true, email, name })),
  };
}

const choose = async (item: string | RegExp) => {
  await userEvent.click(screen.getByRole("button", { name: /^Profile menu/ }));
  await userEvent.click(await screen.findByRole("menuitem", { name: item }));
};

it("shows whoever is signed in, and leads to their settings, usage, news, feedback and sign-out", async () => {
  const getPicture = vi.fn().mockResolvedValue("data:image/png;base64,ana");
  const openPage = vi.fn().mockResolvedValue(undefined);
  const signOut = vi.fn().mockResolvedValue(undefined);
  const { container, signInAs } = renderMenu(
    { getPicture, openPage, signOut },
    { get: vi.fn().mockResolvedValue({ payment: "credits", credits: 1954 }) },
  );
  await signInAs("ana@example.com");
  await waitFor(() =>
    expect(container.querySelector("img")).toHaveAttribute("src", "data:image/png;base64,ana"),
  );
  expect(screen.getByRole("button", { name: /^Profile menu/ })).toHaveTextContent("ana@example.com");

  await choose(/^Settings/);
  expect(onOpenSettings).toHaveBeenCalledOnce();
  await choose(/^What’s new/);
  expect(onShowNews).toHaveBeenCalledOnce();
  await choose(/^Send feedback/);
  expect(onSendFeedback).toHaveBeenCalledOnce();
  await userEvent.click(screen.getByRole("button", { name: /^Profile menu/ }));
  expect(await screen.findByRole("menuitem", { name: /^Usage/ })).toHaveTextContent("1,954 left");
  await userEvent.click(screen.getByRole("menuitem", { name: /^Usage/ }));
  expect(openPage).toHaveBeenCalledExactlyOnceWith("account");
  await choose("Sign out");
  expect(signOut).toHaveBeenCalledOnce();

  getPicture.mockResolvedValue(null);
  await signInAs("bo@example.com");
  expect(container.querySelector("img")).toBeNull();
});

it("shows the name, and the email address only in the menu", async () => {
  const { signInAs } = renderMenu({ getPicture: vi.fn().mockResolvedValue(null) });
  await signInAs("ana@example.com", "Ana Lima");
  const button = screen.getByRole("button", { name: "Profile menu: Ana Lima" });
  expect(button).toHaveTextContent("Ana Lima");
  expect(button).not.toHaveTextContent("ana@example.com");
  await userEvent.click(button);
  expect(await screen.findByText("ana@example.com")).toBeVisible();
});

it("shows a sign-in button while signed out, and keeps settings and feedback", async () => {
  const signIn = vi.fn().mockResolvedValue(undefined);
  const { signInAs } = renderMenu({ signIn });
  await signInAs(null);
  await userEvent.click(screen.getByRole("button", { name: "Sign in" }));
  expect(signIn).toHaveBeenCalledOnce();
  expect(await screen.findByRole("button", { name: "Open browser again" })).toBeVisible();

  onOpenSettings.mockClear();
  await userEvent.click(screen.getByRole("button", { name: "Settings" }));
  expect(onOpenSettings).toHaveBeenCalledOnce();
  expect(screen.getByRole("button", { name: "Send feedback" })).toBeVisible();
  expect(screen.queryByRole("button", { name: /^Profile menu/ })).toBeNull();

  await signInAs("ana@example.com");
  expect(screen.queryByRole("button", { name: "Open browser again" })).toBeNull();
});

it("sends feedback with one click, signed in or not", async () => {
  onSendFeedback.mockClear();
  const { signInAs } = renderMenu({ getPicture: vi.fn().mockResolvedValue(null) });
  await signInAs(null);
  await userEvent.click(screen.getByRole("button", { name: "Send feedback" }));
  await signInAs("ana@example.com");
  await userEvent.click(screen.getByRole("button", { name: "Send feedback" }));
  expect(onSendFeedback).toHaveBeenCalledTimes(2);
});
