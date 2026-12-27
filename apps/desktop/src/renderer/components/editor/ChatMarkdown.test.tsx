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
