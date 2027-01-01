"use client";

import {
  AlertDialog,
  AlertDialogBackdrop,
  AlertDialogClose,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@composer/ui/components/alert-dialog";
import { Button } from "@composer/ui/components/button";

import { deleteMyAccount } from "@/app/(account)/account/actions";

import { ActionButton } from "./ActionButton";

/** `plan` is the name of the plan they pay for, if they have one. */
export function DeleteAccountButton({ plan }: { plan?: string }) {
  return (
    <AlertDialog>
      <AlertDialogTrigger render={<Button variant="danger-quiet" size="xl" />}>Delete account</AlertDialogTrigger>
      <AlertDialogBackdrop />
      <AlertDialogContent>
        <AlertDialogTitle className="text-lg">Delete your account?</AlertDialogTitle>
        <AlertDialogDescription className="text-sm">
          Your credits and everything you published here, such as songs and comments, are gone for good.{" "}
          {plan ? `${plan} ends right away, without a refund. ` : null}
          The projects on your Mac stay.
        </AlertDialogDescription>
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <AlertDialogClose render={<Button variant="ghost" size="xl" />}>Keep it</AlertDialogClose>
          <ActionButton variant="destructive" size="xl" action={deleteMyAccount}>
            Delete account
          </ActionButton>
        </div>
      </AlertDialogContent>
    </AlertDialog>
  );
}
