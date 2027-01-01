"use client";

import { unstable_rethrow } from "next/navigation";
import { useActionState, useId } from "react";
import { Field, FieldHint, FieldLabel } from "@composer/ui/components/field";
import { Input } from "@composer/ui/components/input";

import { createProfile } from "@/app/(site)/profile/actions";
import { FormButton, Problem } from "@/components/form-controls";

import { submitTo } from "./submit-form";

export function CreateProfile() {
  const [problem, action, isPending] = useActionState(
    (previous: string | undefined, form: FormData) =>
      createProfile(previous, form).catch((error) => {
        // The redirect to the new page arrives as an error too.
        unstable_rethrow(error);
        return "Your profile wasn’t created. Check your connection and try again.";
      }),
    undefined,
  );
  const problemId = useId();
  return (
    <form onSubmit={submitTo(action)} className="flex flex-col items-start gap-5">
      <Field className="w-full">
        <FieldLabel className="text-base">Your name, as others will see it</FieldLabel>
        {/* With the pattern, the browser also refuses a name of only spaces, and points at the field. */}
        <Input
          size="xl"
          name="name"
          autoComplete="nickname"
          maxLength={60}
          required
          pattern=".*\S.*"
          title="Type a name that others will see"
        />
        <FieldHint className="text-sm">
          Your page’s address comes from this name. You can change the name later, but the address stays.
        </FieldHint>
      </Field>
      <Problem id={problemId}>{problem}</Problem>
      <FormButton primary disabled={isPending} focusableWhenDisabled>
        {isPending ? "Creating…" : "Create profile"}
      </FormButton>
    </form>
  );
}
