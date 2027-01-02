// @vitest-environment jsdom
import "../../../test/setup-react";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";

import { mockComposerApi } from "../../../test/composer-api";
import { useUpdateNews } from "@/hooks/useUpdateNews";
import { WHATS_NEW } from "@/lib/whats-new";
import { WhatsNewCard, WhatsNewLine } from "./WhatsNew";

function Harness() {
  const news = useUpdateNews();
  return (
    <>
      <WhatsNewLine news={news} />
      <button type="button" className="editor-browser-profile" onClick={() => void news.card.open()}>
        From the menu
      </button>
      <WhatsNewCard news={news} browserOpen />
    </>
  );
}

const line = () => screen.queryByRole("button", { name: `New in ${WHATS_NEW.version}` });

it("opens the card from a line, which is gone once the card was closed", async () => {
  const hasNews = vi.fn().mockResolvedValue(true);
  const markNewsSeen = vi.fn(async () => void hasNews.mockResolvedValue(false));
  window.composer = mockComposerApi({
    updates: { hasNews, markNewsSeen },
  });
  render(<Harness />);
  await waitFor(() => expect(line()).toBeVisible());
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(markNewsSeen).not.toHaveBeenCalled();

  await userEvent.click(line()!);
  expect(await screen.findByRole("dialog")).toHaveTextContent(WHATS_NEW.points[0]!);
  expect(markNewsSeen).toHaveBeenCalledOnce();
  // Back from the release notes in the browser.
  await act(async () => window.dispatchEvent(new FocusEvent("focus")));
  expect(hasNews).toHaveBeenCalledTimes(2);
  expect(line()).not.toBeNull();
  await userEvent.keyboard("{Escape}");
  await waitFor(() => expect(line()).toBeNull());
});

it("shows no line without news, and still opens the card from a menu", async () => {
  window.composer = mockComposerApi();
  render(<Harness />);
  await userEvent.click(screen.getByRole("button", { name: "From the menu" }));
  expect(await screen.findByRole("dialog")).toHaveTextContent(WHATS_NEW.points[0]!);
  expect(line()).toBeNull();
});
