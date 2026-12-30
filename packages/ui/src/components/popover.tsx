"use client";

import * as React from "react";
import {
  Popover as UiPopover,
  PopoverArrow as UiPopoverArrow,
  PopoverClose as UiPopoverClose,
  PopoverContent as UiPopoverContent,
  PopoverDescription as UiPopoverDescription,
  PopoverTitle as UiPopoverTitle,
  PopoverTrigger as UiPopoverTrigger,
} from "@ui-sdk/react/popover";

import { buttonVariants, type ButtonSize, type ButtonVariant } from "@composer/ui/components/button";
import { cn, mergePartClassName } from "@composer/ui/lib/utils";

const Popover = UiPopover;
const PopoverClose = UiPopoverClose;
const PopoverArrow = UiPopoverArrow;

function PopoverTrigger({
  className,
  variant,
  size,
  ...props
}: React.ComponentProps<typeof UiPopoverTrigger> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
}) {
  return (
    <UiPopoverTrigger
      className={mergePartClassName(
        variant
          ? buttonVariants({
              variant,
              size: size ?? (variant === "readout" ? "readout" : undefined),
            })
          : "",
        className,
      )}
      {...props}
    />
  );
}

function PopoverContent({
  className,
  align = "center",
  sideOffset = 4,
  padding = "md",
  ...props
}: React.ComponentProps<typeof UiPopoverContent> & {
  padding?: "sm" | "md";
}) {
  return (
    <UiPopoverContent
      align={align}
      sideOffset={sideOffset}
      className={mergePartClassName(
        cn(
          "z-50 m-0 max-h-(--available-height) w-72 overflow-y-auto overscroll-contain [scrollbar-width:thin] origin-(--transform-origin) rounded-lg border border-border bg-popover text-popover-foreground shadow-(--shadow-floating) outline-none transition-[opacity,scale] duration-150 ease-(--ease-out) data-starting-style:scale-[0.98] data-starting-style:opacity-0 data-ending-style:scale-[0.98] data-ending-style:opacity-0 data-ending-style:duration-100",
          padding === "sm" ? "p-2" : "p-3",
        ),
        className,
      )}
      {...props}
    />
  );
}

function PopoverTitle({
  className,
  tone,
  ...props
}: React.ComponentProps<typeof UiPopoverTitle> & {
  tone?: "muted";
}) {
  return (
    <UiPopoverTitle
      className={mergePartClassName(
        cn(
          "text-sm font-medium",
          tone === "muted" && "text-xs text-muted-foreground",
        ),
        className,
      )}
      {...props}
    />
  );
}

function PopoverDescription({
  className,
  ...props
}: React.ComponentProps<typeof UiPopoverDescription>) {
  return (
    <UiPopoverDescription
      className={mergePartClassName(
        "mt-0.5 text-xs text-muted-foreground",
        className,
      )}
      {...props}
    />
  );
}

export {
  Popover,
  PopoverArrow,
  PopoverClose,
  PopoverContent,
  PopoverDescription,
  PopoverTitle,
  PopoverTrigger,
};
