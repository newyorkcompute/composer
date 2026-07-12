import { describe, expect, it } from "vitest";
import {
  isSpaceTransportBlockedTarget,
  shouldHandleSpaceTransportKey,
  type SpaceTransportDomNode,
} from "./space-transport-shortcut";

function node(
  tagName: string,
  options: {
    role?: string | null;
    isContentEditable?: boolean;
    parent?: SpaceTransportDomNode | null;
  } = {},
): SpaceTransportDomNode {
  return {
    tagName,
    isContentEditable: options.isContentEditable ?? false,
    role: options.role ?? null,
    parent: options.parent ?? null,
  };
}

describe("shouldHandleSpaceTransportKey", () => {
  it("handles the first Space keydown", () => {
    expect(
      shouldHandleSpaceTransportKey({
        key: " ",
        repeat: false,
        target: node("DIV"),
      }),
    ).toBe(true);
  });

  it("ignores repeated Space keydown events", () => {
    expect(
      shouldHandleSpaceTransportKey({
        key: " ",
        repeat: true,
        target: node("DIV"),
      }),
    ).toBe(false);
  });

  it("ignores non-space keys", () => {
    expect(
      shouldHandleSpaceTransportKey({
        key: "Enter",
        repeat: false,
        target: node("DIV"),
      }),
    ).toBe(false);
  });
});

describe("isSpaceTransportBlockedTarget", () => {
  it("blocks text entry controls", () => {
    expect(isSpaceTransportBlockedTarget(node("TEXTAREA"))).toBe(true);
    expect(isSpaceTransportBlockedTarget(node("INPUT"))).toBe(true);
    expect(isSpaceTransportBlockedTarget(node("SELECT"))).toBe(true);
    expect(
      isSpaceTransportBlockedTarget(
        node("DIV", { isContentEditable: true }),
      ),
    ).toBe(true);
  });

  it("blocks native button activation", () => {
    expect(isSpaceTransportBlockedTarget(node("BUTTON"))).toBe(true);
    expect(
      isSpaceTransportBlockedTarget(node("SPAN", { parent: node("BUTTON") })),
    ).toBe(true);
  });

  it("allows the timeline ruler slider to use Space for transport", () => {
    expect(
      isSpaceTransportBlockedTarget(node("DIV", { role: "slider" })),
    ).toBe(false);
  });

  it("blocks resize separators so arrow keys and Space do not toggle transport", () => {
    expect(
      isSpaceTransportBlockedTarget(node("DIV", { role: "separator" })),
    ).toBe(true);
  });

  it("allows transport from generic editor surfaces", () => {
    expect(isSpaceTransportBlockedTarget(node("DIV"))).toBe(false);
    expect(isSpaceTransportBlockedTarget(null)).toBe(false);
  });
});
