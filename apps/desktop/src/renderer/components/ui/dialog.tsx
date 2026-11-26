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

import { buttonVariants } from "@/components/ui/button";
import { mergePartClassName } from "@/components/ui/merge-part-class-name";

const Dialog = UiDialog;
const DialogTrigger = UiDialogTrigger;

type ButtonVariant = NonNullable<
  Parameters<typeof buttonVariants>[0]
>["variant"];
type ButtonSize = NonNullable<Parameters<typeof buttonVariants>[0]>["size"];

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
        variant ? (buttonVariants({ variant, size }) ?? "") : "",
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
        "fixed inset-0 z-60 m-0 size-auto border-0 p-0 overscroll-contain bg-black/65 backdrop-blur-[2px] transition-opacity duration-150 ease-(--ease-out) data-starting-style:opacity-0 data-ending-style:opacity-0 motion-reduce:transition-none",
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
        "fixed inset-0 z-60 m-auto h-fit w-[min(42rem,calc(100vw-2rem))] max-h-[calc(100vh-2rem)] overflow-y-auto overscroll-contain rounded-xl border border-border bg-(--surface-floating) text-foreground shadow-(--shadow-floating) outline-none focus-visible:ring-2 focus-visible:ring-ring/50 transition-[opacity,scale] duration-150 ease-(--ease-out) data-starting-style:scale-[0.98] data-starting-style:opacity-0 data-ending-style:scale-[0.98] data-ending-style:opacity-0 motion-reduce:transition-none",
        className,
      )}
      {...props}
    />
  );
}

function DialogTitle({
  className,
  ...props
}: React.ComponentProps<typeof UiDialogTitle>) {
  return (
    <UiDialogTitle
      className={mergePartClassName("text-sm font-semibold", className)}
      {...props}
    />
  );
}

function DialogDescription({
  className,
  ...props
}: React.ComponentProps<typeof UiDialogDescription>) {
  return (
    <UiDialogDescription
      className={mergePartClassName("mt-0.5 text-xs text-muted-foreground", className)}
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
