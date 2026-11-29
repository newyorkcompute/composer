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

import { buttonVariants } from "@/components/ui/button";
import { mergePartClassName } from "@/components/ui/merge-part-class-name";
import { cn } from "@/lib/utils";

const Popover = UiPopover;
const PopoverClose = UiPopoverClose;
const PopoverArrow = UiPopoverArrow;

type ButtonVariant = NonNullable<
  Parameters<typeof buttonVariants>[0]
>["variant"];
type ButtonSize = NonNullable<Parameters<typeof buttonVariants>[0]>["size"];

function PopoverTrigger({
  className,
  variant,
  size,
  editor,
  active = false,
  ...props
}: React.ComponentProps<typeof UiPopoverTrigger> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
  editor?: "automation" | "inserts";
  active?: boolean;
}) {
  return (
    <UiPopoverTrigger
      className={mergePartClassName(
        cn(
          variant &&
            buttonVariants({
              variant,
              size: size ?? (variant === "readout" ? "readout" : undefined),
            }),
          editor === "automation" && "editor-track-automation-btn",
          editor === "inserts" && "editor-track-fx-btn",
          active && "is-active",
        ),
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
  editor,
  ...props
}: React.ComponentProps<typeof UiPopoverContent> & {
  padding?: "sm" | "md";
  editor?: "automation" | "inserts" | "project";
}) {
  return (
    <UiPopoverContent
      align={align}
      sideOffset={sideOffset}
      className={mergePartClassName(
        cn(
          "z-50 m-0 w-72 origin-(--transform-origin) rounded-lg border border-border bg-popover text-popover-foreground shadow-(--shadow-floating) outline-none transition-[opacity,scale] duration-150 ease-(--ease-out) data-starting-style:scale-[0.98] data-starting-style:opacity-0 data-ending-style:scale-[0.98] data-ending-style:opacity-0 motion-reduce:transition-none",
          padding === "sm" ? "p-2" : "p-3",
          editor === "automation" && "editor-track-automation-popover",
          editor === "inserts" && "editor-track-inserts-popover",
          editor === "project" && "editor-project-settings-popover",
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
  editor,
  ...props
}: React.ComponentProps<typeof UiPopoverTitle> & {
  tone?: "muted";
  editor?: "inserts" | "automation";
}) {
  return (
    <UiPopoverTitle
      className={mergePartClassName(
        cn(
          "text-sm font-medium",
          tone === "muted" && "text-xs text-muted-foreground",
          editor === "inserts" && "editor-track-inserts-title",
          editor === "automation" && "editor-track-automation-title",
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
