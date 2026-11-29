"use client";

import * as React from "react";
import {
  createMenuController,
  Menu as UiMenu,
  MenuContent as UiMenuContent,
  MenuContextTrigger as UiMenuContextTrigger,
  MenuGroup as UiMenuGroup,
  MenuGroupLabel as UiMenuGroupLabel,
  MenuItem as UiMenuItem,
  MenuItemIcon as UiMenuItemIcon,
  MenuItemIndicator as UiMenuItemIndicator,
  MenuRadioGroup as UiMenuRadioGroup,
  MenuRadioItem as UiMenuRadioItem,
  MenuSeparator as UiMenuSeparator,
  MenuShortcut as UiMenuShortcut,
  MenuSub as UiMenuSub,
  MenuSubContent as UiMenuSubContent,
  MenuSubTrigger as UiMenuSubTrigger,
  MenuTrigger as UiMenuTrigger,
  type MenuController,
} from "@ui-sdk/react/menu";

import { buttonVariants } from "@/components/ui/button";
import { mergePartClassName } from "@/components/ui/merge-part-class-name";
import { cn } from "@/lib/utils";
import { PALETTE } from "@/lib/ui/palette";

const SWATCH_CLASS: Record<string, string> = {
  [PALETTE.blue400]: "bg-(--blue-400)",
  [PALETTE.blue500]: "bg-(--blue-500)",
  [PALETTE.green500]: "bg-(--green-500)",
  [PALETTE.yellow500]: "bg-(--yellow-500)",
  [PALETTE.red500]: "bg-(--red-500)",
  [PALETTE.pink500]: "bg-(--pink-500)",
  [PALETTE.tan500]: "bg-(--tan-500)",
  [PALETTE.neutral400]: "bg-(--neutral-400)",
};

const Menu = UiMenu;
const MenuItemIndicator = UiMenuItemIndicator;

type ButtonVariant = NonNullable<
  Parameters<typeof buttonVariants>[0]
>["variant"];
type ButtonSize = NonNullable<Parameters<typeof buttonVariants>[0]>["size"];

function MenuTrigger({
  className,
  variant,
  size,
  ...props
}: React.ComponentProps<typeof UiMenuTrigger> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
}) {
  return (
    <UiMenuTrigger
      className={mergePartClassName(
        variant ? (buttonVariants({ variant, size }) ?? "") : "",
        className,
      )}
      {...props}
    />
  );
}

function MenuContextTrigger({
  className,
  selected = false,
  dragging = false,
  inaudible = false,
  density,
  ...props
}: React.ComponentProps<typeof UiMenuContextTrigger> & {
  selected?: boolean;
  dragging?: boolean;
  inaudible?: boolean;
  density?: "compact" | "default" | "spacious";
}) {
  return (
    <UiMenuContextTrigger
      className={mergePartClassName(
        cn(
          "editor-track-header",
          selected && "is-selected",
          dragging && "is-dragging",
          inaudible && "is-inaudible",
          density === "compact" && "is-row-compact",
          density === "spacious" && "is-row-spacious",
        ),
        className,
      )}
      {...props}
    />
  );
}

function MenuGroup({
  className,
  tight = false,
  ...props
}: React.ComponentProps<typeof UiMenuGroup> & { tight?: boolean }) {
  return (
    <UiMenuGroup
      className={mergePartClassName(
        tight ? "flex flex-col gap-0.5" : "",
        className,
      )}
      {...props}
    />
  );
}

function MenuGroupLabel({
  className,
  variant,
  ...props
}: React.ComponentProps<typeof UiMenuGroupLabel> & {
  variant?: "track" | "caption";
}) {
  return (
    <UiMenuGroupLabel
      className={mergePartClassName(
        cn(
          variant === "track" && "editor-track-menu-heading",
          variant === "caption" &&
            "flex items-center gap-1.5 px-2 py-1 text-[0.6875rem] font-medium text-muted-foreground",
        ),
        className,
      )}
      {...props}
    />
  );
}

function MenuRadioGroup({
  className,
  tight = false,
  ...props
}: React.ComponentProps<typeof UiMenuRadioGroup> & { tight?: boolean }) {
  return (
    <UiMenuRadioGroup
      className={mergePartClassName(
        tight ? "flex flex-col gap-0.5" : "",
        className,
      )}
      {...props}
    />
  );
}

function MenuContent<Payload = unknown>({
  className,
  sideOffset = 4,
  editor,
  ...props
}: React.ComponentProps<typeof UiMenuContent<Payload>> & {
  editor?: "track";
}) {
  return (
    <UiMenuContent<Payload>
      sideOffset={sideOffset}
      className={mergePartClassName(
        cn(
          "z-50 m-0 min-w-44 rounded-lg border border-border bg-popover p-1 text-popover-foreground shadow-(--shadow-floating) outline-none origin-(--transform-origin) transition-[opacity,scale] duration-150 ease-(--ease-out) data-starting-style:scale-[0.98] data-starting-style:opacity-0 data-ending-style:scale-[0.98] data-ending-style:opacity-0 motion-reduce:transition-none",
          editor === "track" && "editor-track-context-menu",
        ),
        className,
      )}
      {...props}
    />
  );
}

function MenuItem({
  className,
  compact = false,
  stack = false,
  swatch,
  ...props
}: React.ComponentProps<typeof UiMenuItem> & {
  compact?: boolean;
  stack?: boolean;
  swatch?: string;
}) {
  return (
    <UiMenuItem
      className={mergePartClassName(
        cn(
          "flex w-full cursor-default items-center gap-2 rounded-md px-2.5 py-2 text-left text-[0.8rem] font-medium outline-none select-none transition-colors data-highlighted:text-foreground data-destructive:text-destructive data-destructive:data-highlighted:text-destructive data-disabled:opacity-50 [&_[data-slot=menu-shortcut]]:ml-auto [&_[data-slot=menu-shortcut]]:pl-6 [&_[data-slot=menu-shortcut]]:font-mono [&_[data-slot=menu-shortcut]]:text-[0.6875rem] [&_[data-slot=menu-shortcut]]:font-normal [&_[data-slot=menu-shortcut]]:text-muted-foreground",
          compact && "py-1.5",
          stack && "flex-col items-start gap-0.5",
          // Swatches keep their hue while highlighted. The shared muted
          // background is more specific than the swatch fill and would cover it.
          !swatch && "data-highlighted:bg-muted",
          swatch &&
            cn(
              "h-5 min-h-0 justify-center rounded-[3px] border border-(--base-white)/20 p-0 data-highlighted:ring-2 data-highlighted:ring-ring data-highlighted:ring-offset-1 data-highlighted:ring-offset-popover",
              SWATCH_CLASS[swatch],
            ),
        ),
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

function MenuShortcut({
  className,
  ...props
}: React.ComponentProps<typeof UiMenuShortcut>) {
  return (
    <UiMenuShortcut
      className={mergePartClassName(
        "ml-auto pl-6 font-mono text-[0.6875rem] font-normal text-muted-foreground",
        className,
      )}
      {...props}
    />
  );
}

const MenuSub = UiMenuSub;

function MenuSubTrigger({
  className,
  ...props
}: React.ComponentProps<typeof UiMenuSubTrigger>) {
  return (
    <UiMenuSubTrigger
      className={mergePartClassName(
        "flex w-full cursor-default items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-[0.8125rem] font-normal outline-none select-none data-highlighted:bg-muted data-highlighted:text-foreground data-disabled:opacity-45",
        className,
      )}
      {...props}
    />
  );
}

function MenuSubContent({
  className,
  sideOffset = 4,
  editor,
  ...props
}: React.ComponentProps<typeof UiMenuSubContent> & {
  editor?: "track";
}) {
  return (
    <UiMenuSubContent
      sideOffset={sideOffset}
      className={mergePartClassName(
        cn(
          "z-50 m-0 min-w-44 rounded-lg border border-border bg-popover p-1 text-popover-foreground shadow-(--shadow-floating) outline-none origin-(--transform-origin) transition-[opacity,scale] duration-150 ease-(--ease-out) data-starting-style:scale-[0.98] data-starting-style:opacity-0 data-ending-style:scale-[0.98] data-ending-style:opacity-0 motion-reduce:transition-none",
          editor === "track" && "editor-track-context-menu",
        ),
        className,
      )}
      {...props}
    />
  );
}

export {
  createMenuController,
  Menu,
  MenuContent,
  MenuContextTrigger,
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
  type MenuController,
};
