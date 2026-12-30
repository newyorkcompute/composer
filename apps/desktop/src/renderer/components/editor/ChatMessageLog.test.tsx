// @vitest-environment jsdom
import "../../../test/setup-react";
import { fireEvent, render, screen } from "@testing-library/react";
import type { UIMessage } from "ai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MessageScroller, MessageScrollerProvider } from "@/components/ui/message-scroller";
import { ChatMessageLog } from "./ChatMessageLog";

const message = (id: string, role: "user" | "assistant"): UIMessage => ({
  id,
  role,
  parts: [{ type: "text", text: id }],
});

const log = (messages: UIMessage[], isSongEmpty = false) => (
  <MessageScrollerProvider autoScroll>
    <MessageScroller>
      <ChatMessageLog
        isSongEmpty={isSongEmpty}
        messages={messages}
        isBusy={false}
        showThinking={false}
        onSuggestionSelect={vi.fn()}
        renderUserMessage={({ id }) => id}
        renderAssistantMessage={({ id }) => id}
      />
    </MessageScroller>
  </MessageScrollerProvider>
);

describe("ChatMessageLog without messages", () => {
  it("suggests a first song until there is something to select", () => {
    const { rerender } = render(log([], true));
    expect(screen.getByText(/^Describe a song/)).toBeTruthy();
    rerender(log([]));
    expect(screen.getByText(/^Select bars/)).toBeTruthy();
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

  it("jumps to a message the user sends after scrolling up, but not to a reply", () => {
    const first = [message("1", "user"), message("2", "assistant")];
    const { rerender } = render(log(first));
    const viewport = screen.getByRole("region", { name: "Messages" });
    const scrollUp = () => {
      fireEvent.wheel(viewport, { deltaY: -500 });
      viewport.scrollTop = 300;
      fireEvent.scroll(viewport);
    };

    scrollUp();
    const sent = [...first, message("3", "user")];
    rerender(log(sent));
    expect(viewport.scrollTop).toBe(800);

    scrollUp();
    rerender(log([...sent, message("4", "assistant")]));
    expect(viewport.scrollTop).toBe(300);
  });
});
