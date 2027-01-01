"use client";

import { useActionState, useId, useState } from "react";
import { Button } from "@composer/ui/components/button";
import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogTitle,
  DialogTrigger,
} from "@composer/ui/components/dialog";
import { Field, FieldLabel } from "@composer/ui/components/field";
import { Textarea } from "@composer/ui/components/textarea";

import { saveProfile, type ProfileState } from "@/app/(site)/people/[handle]/actions";
import { FormButton, Problem, TextField } from "@/components/form-controls";

import { submitTo } from "./submit-form";

export function EditProfile({ name, bio }: { name: string; bio: string }) {
  const [isOpen, setIsOpen] = useState(false);
  const problemId = useId();
  const [state, action, isPending] = useActionState(async (previous: ProfileState, form: FormData) => {
    const next = await saveProfile(previous, form);
    if (next.status === "saved") setIsOpen(false);
    return next;
  }, { status: "idle" });

  return (
    <Dialog open={isOpen} onOpenChange={setIsOpen}>
      <DialogTrigger render={<Button variant="outline" size="xl" />}>Edit profile</DialogTrigger>
      <DialogBackdrop />
      <DialogContent className="w-[min(28rem,calc(100vw-2rem))] p-5 sm:p-6">
        <DialogTitle size="lg">Edit profile</DialogTitle>
        <form onSubmit={submitTo(action)} className="mt-5 flex flex-col gap-5">
          <TextField label="Name" name="name" defaultValue={name} maxLength={60} required />
          <Field>
            <FieldLabel className="text-base">About you</FieldLabel>
            <Textarea name="bio" defaultValue={bio} maxLength={300} className="min-h-20 text-base md:text-base" />
          </Field>
          <Problem id={problemId}>{state.status === "error" ? state.message : undefined}</Problem>
          <div className="flex justify-end gap-2">
            <DialogClose variant="ghost" size="xl">
              Cancel
            </DialogClose>
            <FormButton primary disabled={isPending} focusableWhenDisabled>
              {isPending ? "Saving…" : "Save"}
            </FormButton>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
