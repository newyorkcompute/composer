// @vitest-environment jsdom
import "../../../test/setup-react";
import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { ChatMarkdown } from "./ChatMarkdown";

afterEach(() => vi.unstubAllGlobals());

it("opens Splice's pages and leaves every other link as text", () => {
  const openPage = vi.fn(async () => undefined);
  vi.stubGlobal("composer", { splice: { openPage } });
  render(
    <ChatMarkdown>
      {"[Dusty Top](https://splice.com/sounds/sample/abc/dusty-top) or [this](https://example.com) or [that](https://splice.com/account)"}
    </ChatMarkdown>,
  );
  expect(screen.queryByRole("link")).toBeNull();
  expect(screen.getByText(/or this or that/)).toBeVisible();
  fireEvent.click(screen.getByRole("button"));
  expect(openPage).toHaveBeenCalledExactlyOnceWith(
    "https://splice.com/sounds/sample/abc/dusty-top",
  );
});

const TABLE = "I used these chords:\n\n| Bars | Chords |\n|---|---|\n| 1–3 | **G#m** |\n| 4 | G#m → C# |\n";

it("shows a table", () => {
  render(<ChatMarkdown>{`${TABLE}\nGive it a listen.`}</ChatMarkdown>);
  const rows = screen.getAllByRole("row").map((row) => row.textContent);
  expect(rows).toEqual(["BarsChords", "1–3G#m", "4G#m → C#"]);
  expect(screen.getAllByRole("columnheader")).toHaveLength(2);
  expect(screen.getByText("Give it a listen.")).toBeVisible();
});

it("never shows a table's | marks while the reply is being written", () => {
  const { container, rerender } = render(<ChatMarkdown isStreaming>{""}</ChatMarkdown>);
  for (let end = 1; end <= TABLE.length; end += 1) {
    const written = TABLE.slice(0, end);
    rerender(<ChatMarkdown isStreaming>{written}</ChatMarkdown>);
    expect(container.textContent, written).not.toMatch(/[|]|--/);
  }
  expect(screen.getAllByRole("row")).toHaveLength(3);
});

it("shows a line that starts with | once the reply is finished", () => {
  render(<ChatMarkdown>{"| not a table"}</ChatMarkdown>);
  expect(screen.getByText("| not a table")).toBeVisible();
});

it("keeps tildes and shows checklists", () => {
  const { container } = render(
    <ChatMarkdown>{"From ~90 to ~95 BPM\n\n- [x] Drums\n- [ ] Bass"}</ChatMarkdown>,
  );
  expect(container).toHaveTextContent("From ~90 to ~95 BPM");
  expect(container).toHaveTextContent("☑ Drums");
  expect(container).toHaveTextContent("☐ Bass");
});

it("keeps the words that are already there while more of a reply arrives", () => {
  const { container, rerender } = render(<ChatMarkdown isStreaming>{"A **warm** ba"}</ChatMarkdown>);
  const words = () => [...container.querySelectorAll(".editor-chat-appear")];
  const before = words();
  expect(before.map((word) => word.textContent)).toEqual(["A", "warm", "ba"]);
  rerender(<ChatMarkdown isStreaming>{"A **warm** bass with `C2` notes"}</ChatMarkdown>);
  before.forEach((word, index) => expect(words()[index]).toBe(word));
  expect(words().map((word) => word.textContent)).toEqual(["A", "warm", "bass", "with", "notes"]);
  rerender(<ChatMarkdown>{"A **warm** bass with `C2` notes"}</ChatMarkdown>);
  expect(words()).toHaveLength(0);
});

it("shows bold words as bold from their first letter, and keeps them when the bold ends", () => {
  const reply = "A **warm pad** and `2**3` with **bass**.\n\n- **Drums**: soft";
  const { container, rerender } = render(<ChatMarkdown isStreaming>{""}</ChatMarkdown>);
  const word = (text: string) =>
    [...container.querySelectorAll(".editor-chat-appear")].find(({ textContent }) => textContent === text);
  let warm: Element | undefined;
  for (let end = 1; end <= reply.length; end += 1) {
    rerender(<ChatMarkdown isStreaming>{reply.slice(0, end)}</ChatMarkdown>);
    expect(container.textContent?.replace(/`?2\*{0,2}3?/, ""), reply.slice(0, end)).not.toContain("**");
    warm ??= word("warm");
    if (warm) expect(word("warm")).toBe(warm);
  }
  expect(warm?.closest("strong")).not.toBeNull();
});
