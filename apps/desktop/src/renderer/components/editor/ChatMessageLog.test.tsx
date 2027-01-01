// @vitest-environment jsdom
import "../../../test/setup-react";
import { render, screen } from "@testing-library/react";
import type { UIMessage } from "ai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DEMO_PROJECT } from "@composer/song/demo";
import { EMPTY_PROJECT } from "@composer/song/empty";
import { MessageScroller, MessageScrollerProvider } from "@/components/ui/message-scroller";
import { ChatMessageLog } from "./ChatMessageLog";

const message = (id: string, role: "user" | "assistant"): UIMessage => ({
  id,
  role,
  parts: [{ type: "text", text: id }],
});

const log = (messages: UIMessage[], { song = DEMO_PROJECT, isBusy = false } = {}) => (
  <MessageScrollerProvider autoScroll>
    <MessageScroller>
      <ChatMessageLog
        song={song}
        messages={messages}
        isBusy={isBusy}
        showThinking={false}
        onSuggestionSelect={vi.fn()}
        renderUserMessage={({ id }) => id}
        renderAssistantMessage={({ id }) => id}
      />
    </MessageScroller>
  </MessageScrollerProvider>
);

describe("ChatMessageLog without messages", () => {
  it("asks for a first idea until the song has a track", () => {
    const { rerender } = render(log([], { song: EMPTY_PROJECT }));
    expect(screen.getByText("What do you hear?")).toBeTruthy();
    rerender(log([]));
    expect(screen.getByText("What’s next?")).toBeTruthy();
  });
});

describe("ChatMessageLog scrolling", () => {
  // jsdom has no layout, so give the log 1,000 px of messages in a 200 px window.
  beforeEach(() => {
    vi.spyOn(Element.prototype, "scrollHeight", "get").mockReturnValue(1000);
    vi.spyOn(Element.prototype, "clientHeight", "get").mockReturnValue(200);
    Element.prototype.scrollTo = function (this: Element, options?: ScrollToOptions | number) {
      if (typeof options === "object") this.scrollTop = options.top ?? this.scrollTop;
    };
  });
  afterEach(() => {
    vi.restoreAllMocks();
    Reflect.deleteProperty(Element.prototype, "scrollTo");
  });

  const anchored = () =>
    [...document.querySelectorAll('[data-scroll-anchor="true"]')].map((row) => row.textContent);

  it("puts a message at the top when the user sends it, and keeps it there", () => {
    const saved = [message("1", "user"), message("2", "assistant")];
    const { rerender } = render(log(saved));
    const sent = [...saved, message("3", "user")];
    rerender(log(sent, { isBusy: true }));
    expect(anchored()).toEqual(["3"]);
    rerender(log([...sent, message("4", "assistant")]));
    expect(anchored()).toEqual(["3"]);
  });

  it("puts the first message of an empty chat at the top", () => {
    const { rerender } = render(log([]));
    rerender(log([message("1", "user")], { isBusy: true }));
    expect(anchored()).toEqual(["1"]);
  });

  it("does not take a chat that is loaded or brought back for a message just sent", () => {
    const saved = [message("1", "user")];
    const { rerender } = render(log([]));
    rerender(log(saved));
    expect(anchored()).toEqual([]);
    rerender(log([...saved, message("2", "assistant"), message("3", "user")]));
    expect(anchored()).toEqual([]);
  });

  it("goes to the end after going back to an earlier request", () => {
    const earlier = [message("1", "user"), message("2", "assistant")];
    const { rerender } = render(log([...earlier, message("3", "user")]));
    const viewport = screen.getByRole("region", { name: "Messages" });
    viewport.scrollTop = 300;
    rerender(log(earlier));
    expect(anchored()).toEqual([]);
    expect(viewport.scrollTop).toBe(800);
  });
});
