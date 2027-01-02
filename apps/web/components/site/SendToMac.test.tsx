// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { SendToMac } from "./SendToMac";

const LINK = "https://heycomposer.com/?utm_source=phone";
const share = vi.fn();
const writeText = vi.fn();
const sendBeacon = vi.fn();

beforeEach(() => {
  vi.stubGlobal("IntersectionObserver", class { observe() {} disconnect() {} });
  share.mockReset().mockResolvedValue(undefined);
  writeText.mockReset().mockResolvedValue(undefined);
  sendBeacon.mockReset();
  Object.assign(navigator, { share, clipboard: { writeText }, sendBeacon });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const send = () => {
  render(<SendToMac />);
  fireEvent.click(screen.getByRole("button", { name: "Send to my Mac" }));
};

it("opens the phone's share menu and counts a sent link", async () => {
  send();
  await vi.waitFor(() => expect(sendBeacon).toHaveBeenCalledExactlyOnceWith("/api/mac-link-sent"));
  expect(share).toHaveBeenCalledExactlyOnceWith({ title: "Composer for Mac", url: LINK });
  expect(writeText).not.toHaveBeenCalled();
});

it("does nothing more when someone closes the menu", async () => {
  share.mockRejectedValue(new DOMException("", "AbortError"));
  send();
  await vi.waitFor(() => expect(share).toHaveBeenCalled());
  await Promise.resolve();
  expect(writeText).not.toHaveBeenCalled();
  expect(sendBeacon).not.toHaveBeenCalled();
});

it("copies the link where there is no share menu", async () => {
  Object.assign(navigator, { share: undefined });
  send();
  await screen.findByText("Link copied");
  expect(writeText).toHaveBeenCalledExactlyOnceWith(LINK);
});

it("copies the link where the share menu is refused", async () => {
  share.mockRejectedValue(new DOMException("", "NotAllowedError"));
  send();
  await screen.findByText("Link copied");
});
