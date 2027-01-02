// @vitest-environment jsdom
import "@composer/ui/test/jsdom-shims";
import { afterEach, describe, expect, it, vi } from "vitest";

import { flyToBubble, measureTypedText, toMilliseconds } from "./send-motion";

const copies = () => document.querySelectorAll(".editor-chat-flight").length;

function sendHello() {
  document.body.innerHTML = `
    <div class="editor-chat-panel">
      <div id="row"><div data-slot="bubble"><div>Hello</div></div></div>
      <textarea>Hello</textarea>
    </div>`;
  const typed = measureTypedText(document.querySelector("textarea"), "Hello");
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

  it("only fades the message in with reduced motion", () => {
    const animate = vi.spyOn(Element.prototype, "animate");
    vi.spyOn(window, "matchMedia").mockReturnValue({ matches: true } as MediaQueryList);
    const { row, typed } = sendHello();
    flyToBubble(row, typed);
    expect(copies()).toBe(0);
    expect(animate.mock.calls.map(([keyframes]) => keyframes)).toEqual([{ opacity: [0, 1] }]);
  });

  it("leaves a message in place when a newer one was typed since", () => {
    const { row, typed } = sendHello();
    flyToBubble(row, typed && { ...typed, words: "And a bassline" });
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

it("reads a length of time as it is written in development and in a build", () => {
  expect(toMilliseconds("360ms")).toBe(360);
  expect(toMilliseconds(" .36s")).toBe(360);
});
