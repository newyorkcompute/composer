import { describe, expect, it } from "vitest";
import { shortcutLabel } from "./shortcut-list";

describe("shortcutLabel", () => {
  it.each([
    ["mod+shift+Z", "⇧⌘Z", "Ctrl+Shift+Z"],
    ["alt+Drag", "⌥ Drag", "Alt+Drag"],
    ["mod++", "⌘+", "Ctrl++"],
    ["mod+-", "⌘-", "Ctrl+-"],
    ["Return", "Return", "Enter"],
    ["R", "R", "R"],
  ])("writes %s as %s on a Mac and %s elsewhere", (keys, mac, other) => {
    expect(shortcutLabel(keys, true)).toBe(mac);
    expect(shortcutLabel(keys, false)).toBe(other);
  });
});
