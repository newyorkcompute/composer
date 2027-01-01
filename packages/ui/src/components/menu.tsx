"use client";

import * as React from "react";
import {
  createMenuController,
  Menu as UiMenu,
  MenuCheckboxItem as UiMenuCheckboxItem,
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

import { Check } from "lucide-react";

import type {} from "../css-custom-properties";
import { buttonVariants, type ButtonSize, type ButtonVariant } from "@composer/ui/components/button";
import { cn, mergePartClassName } from "@composer/ui/lib/utils";

const Menu = UiMenu;
const MenuContextTrigger = UiMenuContextTrigger;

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
        variant ? buttonVariants({ variant, size }) : "",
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
  variant?: "caption";
}) {
  return (
    <UiMenuGroupLabel
      className={mergePartClassName(
        variant === "caption"
          ? "flex items-center gap-1.5 px-2 py-1 text-[0.6875rem] font-medium text-muted-foreground"
          : "",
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
  ...props
}: React.ComponentProps<typeof UiMenuContent<Payload>>) {
  return (
    <UiMenuContent<Payload>
      sideOffset={sideOffset}
      className={mergePartClassName(
        "z-50 m-0 max-h-(--available-height) min-w-44 overflow-y-auto overscroll-contain rounded-lg [scrollbar-width:thin] border border-border bg-popover p-1 text-popover-foreground shadow-(--shadow-floating) outline-none origin-(--transform-origin) transition-[opacity,scale] duration-150 ease-(--ease-out) data-starting-style:scale-[0.98] data-starting-style:opacity-0 data-ending-style:scale-[0.98] data-ending-style:opacity-0 data-ending-style:duration-100 data-[modality=keyboard]:duration-0",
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
  style,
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
          "flex w-full cursor-default items-center gap-2 rounded-md px-2.5 py-2 text-left text-[0.8125rem] font-medium outline-none select-none data-highlighted:text-foreground data-destructive:text-danger data-destructive:data-highlighted:text-danger data-disabled:opacity-50 [&_[data-slot=menu-shortcut]]:ml-auto [&_[data-slot=menu-shortcut]]:pl-6 [&_[data-slot=menu-shortcut]]:font-mono [&_[data-slot=menu-shortcut]]:text-[0.6875rem] [&_[data-slot=menu-shortcut]]:font-normal [&_[data-slot=menu-shortcut]]:text-muted-foreground",
          compact && "py-1.5",
          stack && "flex-col items-start gap-0.5",
          // Swatches keep their hue while highlighted. The shared muted
          // background is more specific than the swatch fill and would cover it.
          !swatch && "data-highlighted:bg-muted",
          swatch &&
            "h-5 min-h-0 justify-center rounded-[3px] border border-foreground/20 bg-(--menu-swatch) p-0 data-highlighted:ring-2 data-highlighted:ring-ring data-highlighted:ring-offset-1 data-highlighted:ring-offset-popover",
        ),
        className,
      )}
      style={swatch ? { ...style, "--menu-swatch": swatch } : style}
      {...props}
    />
  );
}

function MenuRadioItem({
  className,
  compact = false,
  detail,
  children,
  ...props
}: Omit<React.ComponentProps<typeof UiMenuRadioItem>, "children"> & {
  children?: React.ReactNode;
  compact?: boolean;
  /** In gray before the check mark, which keeps its space so that the details of all rows line up. */
  detail?: React.ReactNode;
}) {
  return (
    <UiMenuRadioItem
      className={mergePartClassName(
        cn(
          "flex w-full cursor-default items-center gap-2 rounded-md px-2.5 py-2 text-left text-[0.8125rem] font-medium outline-none select-none data-highlighted:bg-muted data-highlighted:text-foreground data-disabled:opacity-50",
          compact && "py-1.5",
        ),
        className,
      )}
      {...props}
    >
      {children}{" "}
      {detail && (
        <span className="ml-auto shrink-0 text-[0.6875rem] font-normal text-muted-foreground tabular-nums">
          {detail}
        </span>
      )}
      <span className={cn("inline-flex shrink-0 items-center", detail ? "w-3" : "ml-auto")}>
        <UiMenuItemIndicator>
          <Check size={12} aria-hidden />
        </UiMenuItemIndicator>
      </span>
    </UiMenuRadioItem>
  );
}

/** Keeps the menu open, unless `closeOnSelect` says otherwise. */
function MenuCheckboxItem({
  className,
  hint,
  children,
  ...props
}: Omit<React.ComponentProps<typeof UiMenuCheckboxItem>, "children"> & {
  children?: React.ReactNode;
  /** In gray under the text. */
  hint?: React.ReactNode;
}) {
  return (
    <UiMenuCheckboxItem
      className={mergePartClassName(
        "flex w-full cursor-default items-center gap-2 rounded-md px-2.5 py-2 text-left text-[0.8125rem] font-medium outline-none select-none data-highlighted:bg-muted data-highlighted:text-foreground data-disabled:opacity-50",
        className,
      )}
      {...props}
    >
      <span className="flex min-w-0 flex-col gap-0.5">
        <span>{children}</span>{" "}
        {hint && <span className="text-xs font-normal text-muted-foreground">{hint}</span>}
      </span>
      <span className="ml-auto inline-flex w-3.5 shrink-0 items-center">
        <UiMenuItemIndicator>
          <Check size={14} aria-hidden />
        </UiMenuItemIndicator>
      </span>
    </UiMenuCheckboxItem>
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
  ...props
}: React.ComponentProps<typeof UiMenuSubContent>) {
  return (
    <UiMenuSubContent
      sideOffset={sideOffset}
      className={mergePartClassName(
        "z-50 m-0 max-h-(--available-height) min-w-44 overflow-y-auto overscroll-contain rounded-lg [scrollbar-width:thin] border border-border bg-popover p-1 text-popover-foreground shadow-(--shadow-floating) outline-none origin-(--transform-origin) transition-[opacity,scale] duration-150 ease-(--ease-out) data-starting-style:scale-[0.98] data-starting-style:opacity-0 data-ending-style:scale-[0.98] data-ending-style:opacity-0 data-ending-style:duration-100 data-[modality=keyboard]:duration-0",
        className,
      )}
      {...props}
    />
  );
}

export {
  createMenuController,
  Menu,
  MenuCheckboxItem,
  MenuContent,
  MenuContextTrigger,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuItemIcon,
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
