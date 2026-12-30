"use client";

import type * as React from "react";
import { CircleAlertIcon, CircleCheckIcon, InfoIcon, LoaderCircleIcon, XIcon } from "lucide-react";
import {
  Toast,
  ToastAction,
  ToastClose,
  ToastDescription,
  ToastRegion,
  ToastTitle,
  toast,
} from "@ui-sdk/react/toast";

import { buttonVariants } from "@composer/ui/components/button";
import { cn } from "@composer/ui/lib/utils";

const ICONS = [
  { Icon: CircleCheckIcon, className: "text-success not-in-data-[type=success]:hidden" },
  { Icon: CircleAlertIcon, className: "text-danger not-in-data-[type=error]:hidden" },
  { Icon: InfoIcon, className: "text-muted-foreground not-in-data-[type=info]:hidden" },
  {
    Icon: LoaderCircleIcon,
    className: "animate-spin text-muted-foreground not-in-data-[type=loading]:hidden",
  },
];

/** Shows what `toast()` is called with, the newest one at a time. Put it once in a layout. */
function Toaster({
  align,
  raised = false,
}: Pick<React.ComponentProps<typeof ToastRegion>, "align"> & {
  /** Keeps clear of a bar along the bottom of the window. */
  raised?: boolean;
}) {
  return (
    <ToastRegion
      maxVisible={1}
      align={align}
      data-raised={raised || undefined}
      className="m-4 data-raised:mb-14 data-raised:text-sm h-(--toast-front-height) w-[min(24rem,calc(100vw-2rem))]"
    >
      {({ type }) => (
        <Toast className="absolute inset-x-0 bottom-0 flex translate-x-(--toast-swipe-x,0) translate-y-(--toast-swipe-y,0) items-start gap-3 rounded-xl border border-border bg-popover p-4 text-popover-foreground shadow-(--shadow-floating) transition-[translate,opacity] duration-300 ease-(--ease-out) select-none data-ending-style:translate-y-3 data-ending-style:opacity-0 data-ending-style:duration-150 data-starting-style:translate-y-6 data-starting-style:opacity-0 data-swiping:transition-none">
          {ICONS.map(({ Icon, className }) => (
            <Icon
              key={Icon.displayName}
              aria-hidden
              className={cn("mt-0.5 size-5 shrink-0", className)}
            />
          ))}
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            <ToastTitle className="font-medium" />
            <ToastDescription className="text-sm text-muted-foreground" />
          </div>
          <ToastAction className={buttonVariants({ variant: "outline", size: "sm" })} />
          {type !== "loading" && (
            <ToastClose
              aria-label="Close notification"
              className={buttonVariants({
                variant: "quiet",
                size: "icon",
                className: "-my-1 -me-1",
              })}
            >
              <XIcon aria-hidden />
            </ToastClose>
          )}
        </Toast>
      )}
    </ToastRegion>
  );
}

export { Toaster, toast };
