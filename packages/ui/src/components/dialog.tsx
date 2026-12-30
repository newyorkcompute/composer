"use client";

import * as React from "react";
import {
  Dialog as UiDialog,
  DialogBackdrop as UiDialogBackdrop,
  DialogClose as UiDialogClose,
  DialogContent as UiDialogContent,
  DialogDescription as UiDialogDescription,
  DialogTitle as UiDialogTitle,
  DialogTrigger as UiDialogTrigger,
} from "@ui-sdk/react/dialog";

import { buttonVariants, type ButtonSize, type ButtonVariant } from "@composer/ui/components/button";
import { mergePartClassName } from "@composer/ui/lib/utils";

const Dialog = UiDialog;
const DialogTrigger = UiDialogTrigger;

function DialogClose({
  className,
  variant,
  size,
  ...props
}: React.ComponentProps<typeof UiDialogClose> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
}) {
  return (
    <UiDialogClose
      className={mergePartClassName(
        variant ? buttonVariants({ variant, size }) : "",
        className,
      )}
      {...props}
    />
  );
}

function DialogBackdrop({
  className,
  ...props
}: React.ComponentProps<typeof UiDialogBackdrop>) {
  return (
    <UiDialogBackdrop
      className={mergePartClassName(
        "fixed inset-0 z-60 m-0 size-auto border-0 p-0 overscroll-contain bg-overlay backdrop-blur-[2px] transition-opacity duration-150 ease-(--ease-out) data-starting-style:opacity-0 data-ending-style:opacity-0 data-ending-style:duration-100",
        className,
      )}
      {...props}
    />
  );
}

function DialogContent({
  className,
  ...props
}: React.ComponentProps<typeof UiDialogContent>) {
  return (
    <UiDialogContent
      className={mergePartClassName(
        "fixed inset-0 z-60 m-auto h-fit w-[min(42rem,calc(100vw-2rem))] max-h-[calc(100vh-2rem)] overflow-y-auto overscroll-contain rounded-xl border border-border bg-(--surface-floating) text-foreground shadow-(--shadow-floating) outline-none focus-visible:ring-2 focus-visible:ring-ring/50 transition-[opacity,scale] duration-150 ease-(--ease-out) data-starting-style:scale-[0.98] data-starting-style:opacity-0 data-ending-style:scale-[0.98] data-ending-style:opacity-0 data-ending-style:duration-100",
        className,
      )}
      {...props}
    />
  );
}

type DialogTextSize = "default" | "lg";

function DialogTitle({
  className,
  size = "default",
  ...props
}: React.ComponentProps<typeof UiDialogTitle> & { size?: DialogTextSize }) {
  return (
    <UiDialogTitle
      className={mergePartClassName(
        size === "lg" ? "text-2xl leading-tight font-semibold tracking-tight" : "text-sm font-semibold",
        className,
      )}
      {...props}
    />
  );
}

function DialogDescription({
  className,
  size = "default",
  ...props
}: React.ComponentProps<typeof UiDialogDescription> & { size?: DialogTextSize }) {
  return (
    <UiDialogDescription
      className={mergePartClassName(
        size === "lg" ? "mt-0.5 text-sm text-muted-foreground" : "mt-0.5 text-xs text-muted-foreground",
        className,
      )}
      {...props}
    />
  );
}

export {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
};
