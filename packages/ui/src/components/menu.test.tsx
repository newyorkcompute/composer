// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import {
  Menu,
  MenuContent,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuItemIcon,
  MenuItemIndicator,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  MenuShortcut,
  MenuSub,
  MenuSubContent,
  MenuSubTrigger,
  MenuTrigger,
} from "./menu";

function showMenu() {
  const onDuplicate = vi.fn();
  const onSnapChange = vi.fn();
  render(
    <Menu>
      <MenuTrigger variant="ghost" size="sm">
        Clip
      </MenuTrigger>
      <MenuContent>
        <MenuGroup tight>
          <MenuGroupLabel variant="caption">Edit</MenuGroupLabel>
          <MenuItem compact onClick={onDuplicate}>
            <MenuItemIcon>+</MenuItemIcon>
            Duplicate
            <MenuShortcut>D</MenuShortcut>
          </MenuItem>
          <MenuItem stack disabled>
            Split
          </MenuItem>
          <MenuItem swatch="red" aria-label="Red" />
        </MenuGroup>
        <MenuSeparator />
        <MenuRadioGroup tight defaultValue="bar" onValueChange={onSnapChange}>
          <MenuRadioItem compact value="bar">
            Bar
            <MenuItemIndicator />
          </MenuRadioItem>
          <MenuRadioItem value="beat">Beat</MenuRadioItem>
        </MenuRadioGroup>
        <MenuSub>
          <MenuSubTrigger>Export</MenuSubTrigger>
          <MenuSubContent>
            <MenuItem>As WAV</MenuItem>
          </MenuSubContent>
        </MenuSub>
      </MenuContent>
    </Menu>,
  );
  return { onDuplicate, onSnapChange, trigger: screen.getByRole("button", { name: "Clip" }) };
}

describe("Menu", () => {
  it("runs the item that was picked, closes, and gives the focus back", async () => {
    const user = userEvent.setup();
    const { onDuplicate, trigger } = showMenu();
    await user.click(trigger);
    expect(screen.getByRole("menuitem", { name: "Split" })).toHaveAttribute("aria-disabled", "true");
    await user.click(screen.getByRole("menuitem", { name: /Duplicate/ }));
    expect(onDuplicate).toHaveBeenCalledOnce();
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  it("checks one of a group", async () => {
    const user = userEvent.setup();
    const { onSnapChange, trigger } = showMenu();
    await user.click(trigger);
    expect(screen.getByRole("menuitemradio", { name: "Bar" })).toBeChecked();
    await user.click(screen.getByRole("menuitemradio", { name: "Beat" }));
    expect(onSnapChange.mock.calls[0]![0]).toBe("beat");
  });

  it("shows a color as the whole item", async () => {
    const { trigger } = showMenu();
    await userEvent.click(trigger);
    const swatch = screen.getByRole("menuitem", { name: "Red" });
    expect(swatch.style.getPropertyValue("--menu-swatch")).toBe("red");
    // Highlighting it must not paint over the color.
    expect(swatch).not.toHaveClass("data-highlighted:bg-muted");
  });

  it("opens a menu inside the menu with the keyboard", async () => {
    const user = userEvent.setup();
    const { trigger } = showMenu();
    await user.click(trigger);
    screen.getByRole("menuitem", { name: "Export" }).focus();
    await user.keyboard("{ArrowRight}");
    expect(await screen.findByRole("menuitem", { name: "As WAV" })).toBeInTheDocument();
  });
});
