"use client";

import { CircleCheckIcon, XIcon } from "lucide-react";
import {
  Toast,
  ToastClose,
  ToastDescription,
  ToastRegion,
  ToastTitle,
  toast,
} from "@ui-sdk/react/toast";

import { buttonVariants } from "@composer/ui/components/button";

/** Shows what `toast()` is called with, the newest one at a time. Put it once in a layout. */
function Toaster() {
  return (
    <ToastRegion
      maxVisible={1}
      className="m-4 h-(--toast-front-height) w-[min(24rem,calc(100vw-2rem))]"
    >
      {() => (
        <Toast className="absolute inset-x-0 bottom-0 flex translate-x-(--toast-swipe-x,0) translate-y-(--toast-swipe-y,0) items-start gap-3 rounded-xl border border-border bg-popover p-4 text-popover-foreground shadow-(--shadow-floating) transition-[translate,opacity] duration-300 ease-(--ease-out) select-none data-ending-style:translate-y-3 data-ending-style:opacity-0 data-ending-style:duration-150 data-starting-style:translate-y-6 data-starting-style:opacity-0 data-swiping:transition-none">
          <CircleCheckIcon
            aria-hidden
            className="mt-0.5 size-5 shrink-0 text-success not-in-data-[type=success]:hidden"
          />
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            <ToastTitle className="font-medium" />
            <ToastDescription className="text-sm text-muted-foreground" />
          </div>
          <ToastClose
            aria-label="Close notification"
            className={buttonVariants({ variant: "quiet", size: "icon", className: "-my-1 -me-1" })}
          >
            <XIcon aria-hidden />
          </ToastClose>
        </Toast>
      )}
    </ToastRegion>
  );
}

export { Toaster, toast };
