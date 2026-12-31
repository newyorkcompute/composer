import { describe, expect, it } from "vitest";
import {
  isTransportBlockedTarget,
  transportActionForLetter,
  transportActionForPressKey,
  type TransportDomNode,
} from "./transport-shortcut";

function node(
  tagName: string,
  options: {
    role?: string | null;
    isContentEditable?: boolean;
    parent?: TransportDomNode | null;
  } = {},
): TransportDomNode {
  return {
    tagName,
    isContentEditable: options.isContentEditable ?? false,
    role: options.role ?? null,
    parent: options.parent ?? null,
  };
}

function key(name: string, held: Partial<KeyboardEvent> = {}) {
  return {
    key: name,
    metaKey: false,
    ctrlKey: false,
    altKey: false,
    shiftKey: false,
    repeat: false,
    ...held,
  };
}

describe("transport keys", () => {
  it("plays with Space and goes to the start with Return, once per press", () => {
    expect(transportActionForPressKey(key(" "))).toBe("toggle-playback");
    expect(transportActionForPressKey(key("Enter"))).toBe("go-to-start");
    expect(transportActionForPressKey(key(" ", { repeat: true }))).toBeNull();
    expect(transportActionForPressKey(key("Enter", { shiftKey: true }))).toBeNull();
  });

  it("maps letters, also with caps lock on, but not with Shift", () => {
    expect(transportActionForLetter(key("r"))).toBe("record");
    expect(transportActionForLetter(key("C"))).toBe("toggle-cycle");
    expect(transportActionForLetter(key("k"))).toBe("toggle-metronome");
    expect(transportActionForLetter(key("x"))).toBe("toggle-mixer");
    expect(transportActionForLetter(key("K", { shiftKey: true }))).toBeNull();
  });

  it("leaves Command+C, Command+K, Command+R and Command+X to others", () => {
    expect(transportActionForLetter(key("l", { metaKey: true }))).toBe("cycle-selection");
    for (const letter of ["c", "k", "r", "x"]) {
      expect(transportActionForLetter(key(letter, { metaKey: true }))).toBeNull();
    }
  });
});

describe("isTransportBlockedTarget", () => {
  it("blocks text entry controls", () => {
    expect(isTransportBlockedTarget(node("TEXTAREA"))).toBe(true);
    expect(isTransportBlockedTarget(node("INPUT"))).toBe(true);
    expect(isTransportBlockedTarget(node("SELECT"))).toBe(true);
    expect(
      isTransportBlockedTarget(
        node("DIV", { isContentEditable: true }),
      ),
    ).toBe(true);
  });

  it("blocks native button activation", () => {
    expect(isTransportBlockedTarget(node("BUTTON"))).toBe(true);
    expect(
      isTransportBlockedTarget(node("SPAN", { parent: node("BUTTON") })),
    ).toBe(true);
  });

  it("allows the timeline ruler slider to use Space for transport", () => {
    expect(
      isTransportBlockedTarget(node("DIV", { role: "slider" })),
    ).toBe(false);
  });

  it("blocks resize separators so arrow keys and Space do not toggle transport", () => {
    expect(
      isTransportBlockedTarget(node("DIV", { role: "separator" })),
    ).toBe(true);
  });

  it("allows transport from generic editor surfaces", () => {
    expect(isTransportBlockedTarget(node("DIV"))).toBe(false);
    expect(isTransportBlockedTarget(null)).toBe(false);
  });
});
