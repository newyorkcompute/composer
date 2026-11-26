"use client";

import * as React from "react";
import {
  AlertDialog as UiAlertDialog,
  AlertDialogBackdrop as UiAlertDialogBackdrop,
  AlertDialogClose as UiAlertDialogClose,
  AlertDialogContent as UiAlertDialogContent,
  AlertDialogDescription as UiAlertDialogDescription,
  AlertDialogShortcut as UiAlertDialogShortcut,
  AlertDialogTitle as UiAlertDialogTitle,
  AlertDialogTrigger as UiAlertDialogTrigger,
  createAlertDialogController,
  createConfirm,
  type AlertDialogController,
} from "@ui-sdk/react/alert-dialog";

import { buttonVariants } from "@/components/ui/button";
import { mergePartClassName } from "@/components/ui/merge-part-class-name";

const AlertDialog = UiAlertDialog;
const AlertDialogTrigger = UiAlertDialogTrigger;
const AlertDialogClose = UiAlertDialogClose;
const AlertDialogShortcut = UiAlertDialogShortcut;

function AlertDialogBackdrop({
  className,
  ...props
}: React.ComponentProps<typeof UiAlertDialogBackdrop>) {
  return (
    <UiAlertDialogBackdrop
      className={mergePartClassName(
        "fixed inset-0 z-70 m-0 size-auto border-0 p-0 overscroll-contain bg-black/65 backdrop-blur-[2px] transition-opacity duration-150 ease-(--ease-out) data-starting-style:opacity-0 data-ending-style:opacity-0 motion-reduce:transition-none",
        className,
      )}
      {...props}
    />
  );
}

function AlertDialogContent<Payload = unknown>({
  className,
  ...props
}: React.ComponentProps<typeof UiAlertDialogContent<Payload>>) {
  return (
    <UiAlertDialogContent<Payload>
      className={mergePartClassName(
        "fixed inset-0 z-70 m-auto h-fit w-[min(28rem,calc(100vw-2rem))] max-h-[calc(100vh-2rem)] overflow-y-auto overscroll-contain rounded-xl border border-border bg-(--surface-floating) p-5 text-foreground shadow-(--shadow-floating) outline-none focus-visible:ring-2 focus-visible:ring-ring/50 transition-[opacity,scale] duration-150 ease-(--ease-out) data-starting-style:scale-[0.98] data-starting-style:opacity-0 data-ending-style:scale-[0.98] data-ending-style:opacity-0 motion-reduce:transition-none",
        className,
      )}
      {...props}
    />
  );
}

function AlertDialogTitle({
  className,
  ...props
}: React.ComponentProps<typeof UiAlertDialogTitle>) {
  return (
    <UiAlertDialogTitle
      className={mergePartClassName("text-sm font-semibold", className)}
      {...props}
    />
  );
}

function AlertDialogDescription({
  className,
  ...props
}: React.ComponentProps<typeof UiAlertDialogDescription>) {
  return (
    <UiAlertDialogDescription
      className={mergePartClassName(
        "mt-1.5 text-xs leading-relaxed text-muted-foreground",
        className,
      )}
      {...props}
    />
  );
}

export type ConfirmAlertDialogPayload = {
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
};

type ConfirmAlertDialogProps = {
  controller: ReturnType<typeof createConfirm<ConfirmAlertDialogPayload>>["controller"];
  agentConfirm?: string;
  finalFocus?: React.ComponentProps<typeof UiAlertDialogContent>["finalFocus"];
};

function ConfirmAlertDialog({
  controller,
  agentConfirm,
  finalFocus,
}: ConfirmAlertDialogProps) {
  return (
    <AlertDialog controller={controller}>
      <AlertDialogBackdrop />
      <AlertDialogContent<ConfirmAlertDialogPayload> finalFocus={finalFocus}>
        {(state) => (
          <>
            <AlertDialogTitle>{state.payload?.title ?? ""}</AlertDialogTitle>
            <AlertDialogDescription>
              {state.payload?.description ?? ""}
            </AlertDialogDescription>
            <div className="mt-4 flex justify-end gap-2">
              <AlertDialogClose
                className={buttonVariants({ variant: "outline", size: "sm" })}
              >
                {state.payload?.cancelLabel ?? "Cancel"}
              </AlertDialogClose>
              <AlertDialogClose
                value="confirm"
                data-agent-confirm={agentConfirm}
                className={buttonVariants({
                  variant: state.payload?.destructive ? "destructive" : "default",
                  size: "sm",
                })}
              >
                {state.payload?.confirmLabel ?? "Continue"}
              </AlertDialogClose>
            </div>
          </>
        )}
      </AlertDialogContent>
    </AlertDialog>
  );
}

export {
  AlertDialog,
  AlertDialogBackdrop,
  AlertDialogClose,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogShortcut,
  AlertDialogTitle,
  AlertDialogTrigger,
  ConfirmAlertDialog,
  createAlertDialogController,
  createConfirm,
  type AlertDialogController,
};
