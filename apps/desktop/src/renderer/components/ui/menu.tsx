"use client";

import * as React from "react";
import {
  Menu as UiMenu,
  MenuContent as UiMenuContent,
  MenuGroup as UiMenuGroup,
  MenuGroupLabel as UiMenuGroupLabel,
  MenuItem as UiMenuItem,
  MenuItemIcon as UiMenuItemIcon,
  MenuItemIndicator as UiMenuItemIndicator,
  MenuRadioGroup as UiMenuRadioGroup,
  MenuRadioItem as UiMenuRadioItem,
  MenuSeparator as UiMenuSeparator,
  MenuTrigger as UiMenuTrigger,
} from "@ui-sdk/react/menu";

import { mergePartClassName } from "@/components/ui/merge-part-class-name";

const Menu = UiMenu;
const MenuTrigger = UiMenuTrigger;
const MenuGroup = UiMenuGroup;
const MenuGroupLabel = UiMenuGroupLabel;
const MenuRadioGroup = UiMenuRadioGroup;
const MenuItemIndicator = UiMenuItemIndicator;

function MenuContent({
  className,
  sideOffset = 4,
  ...props
}: React.ComponentProps<typeof UiMenuContent>) {
  return (
    <UiMenuContent
      sideOffset={sideOffset}
      className={mergePartClassName(
        "z-50 m-0 min-w-44 rounded-lg border border-border bg-popover p-1 text-popover-foreground shadow-(--shadow-floating) outline-none origin-(--transform-origin) transition-[opacity,scale] duration-150 ease-(--ease-out) data-starting-style:scale-[0.98] data-starting-style:opacity-0 data-ending-style:scale-[0.98] data-ending-style:opacity-0 motion-reduce:transition-none",
        className,
      )}
      {...props}
    />
  );
}

function MenuItem({
  className,
  ...props
}: React.ComponentProps<typeof UiMenuItem>) {
  return (
    <UiMenuItem
      className={mergePartClassName(
        "flex w-full cursor-default items-center gap-2 rounded-md px-2.5 py-2 text-left text-[0.8rem] font-medium outline-none select-none transition-colors data-highlighted:bg-muted data-highlighted:text-foreground data-disabled:opacity-50",
        className,
      )}
      {...props}
    />
  );
}

function MenuRadioItem({
  className,
  ...props
}: React.ComponentProps<typeof UiMenuRadioItem>) {
  return (
    <UiMenuRadioItem
      className={mergePartClassName(
        "flex w-full cursor-default items-center gap-2 rounded-md px-2.5 py-2 text-left text-[0.8rem] font-medium outline-none select-none transition-colors data-checked:bg-secondary data-checked:text-secondary-foreground data-highlighted:bg-muted data-highlighted:text-foreground data-disabled:opacity-50",
        className,
      )}
      {...props}
    />
  );
}

function MenuItemIcon({
  className,
  ...props
}: React.ComponentProps<typeof UiMenuItemIcon>) {
  return (
    <UiMenuItemIcon
      className={mergePartClassName(
        "inline-flex shrink-0 items-center justify-center [&_svg]:size-3.5",
        className,
      )}
      {...props}
    />
  );
}

function MenuSeparator({
  className,
  ...props
}: React.ComponentProps<typeof UiMenuSeparator>) {
  return (
    <UiMenuSeparator
      className={mergePartClassName("my-1 h-px bg-border", className)}
      {...props}
    />
  );
}

export {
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
  MenuTrigger,
};
