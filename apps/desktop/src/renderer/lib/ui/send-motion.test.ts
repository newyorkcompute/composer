// @vitest-environment jsdom
import "@composer/ui/test/jsdom-shims";
import { afterEach, describe, expect, it, vi } from "vitest";

import { flyToBubble, measureTypedText } from "./send-motion";

const copies = () => document.querySelectorAll(".editor-chat-flight").length;

function sendHello() {
  document.body.innerHTML = `
    <div class="editor-chat-panel">
      <div id="row"><div data-slot="bubble"><div>Hello</div></div></div>
      <textarea>Hello</textarea>
    </div>`;
  const typed = measureTypedText(document.querySelector("textarea"));
  return { row: document.getElementById("row")!, typed };
}

describe("flyToBubble", () => {
  afterEach(() => vi.restoreAllMocks());

  it("flies a copy that is gone once it lands", async () => {
    const { row, typed } = sendHello();
    flyToBubble(row, typed);
    expect(copies()).toBe(1);
    await vi.waitFor(() => expect(copies()).toBe(0));
  });

  it("leaves the message in place with reduced motion", () => {
    vi.spyOn(window, "matchMedia").mockReturnValue({ matches: true } as MediaQueryList);
    const { row, typed } = sendHello();
    flyToBubble(row, typed);
    expect(copies()).toBe(0);
  });

  it("leaves a message in place that waited in line", () => {
    const { row, typed } = sendHello();
    const now = performance.now();
    vi.spyOn(performance, "now").mockReturnValue(now + 5000);
    flyToBubble(row, typed);
    expect(copies()).toBe(0);
  });
});
