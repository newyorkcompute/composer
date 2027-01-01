"use client";

import { unstable_rethrow } from "next/navigation";
import { useActionState, useId, useState } from "react";
import { Avatar } from "@composer/ui/components/avatar";
import { Field, FieldHint, FieldLabel } from "@composer/ui/components/field";
import { Input } from "@composer/ui/components/input";

import { createProfile } from "@/app/(site)/profile/actions";
import { FormButton, Problem } from "@/components/form-controls";

import { setPictureIn, useOwnPicture } from "./own-picture";
import { PictureButtons } from "./PictureButtons";
import { submitTo } from "./submit-form";

export function CreateProfile({ googlePicture }: { googlePicture?: string }) {
  const [name, setName] = useState("");
  const picture = useOwnPicture("picture", { address: googlePicture ?? null, isGoogles: googlePicture !== undefined });
  const [problem, action, isPending] = useActionState(
    (previous: string | undefined, form: FormData) => {
      setPictureIn(form, picture);
      return createProfile(previous, form).catch((error) => {
        // The redirect to the new page arrives as an error too.
        unstable_rethrow(error);
        return "Your profile wasn’t created. Check your connection and try again.";
      });
    },
    undefined,
  );
  const problemId = useId();
  const pictureProblemId = useId();
  return (
    <form onSubmit={submitTo(action)} className="flex flex-col items-start gap-5">
      <div className="flex items-center gap-4">
        <Avatar name={name.trim() || "?"} picture={picture.address} className="size-21 text-3xl" />
        <div className="flex flex-wrap gap-1.5">
          <PictureButtons picture={picture} googlePicture={googlePicture} />
        </div>
      </div>
      <Problem id={pictureProblemId}>{picture.problem}</Problem>
      <Field className="w-full">
        <FieldLabel className="text-base">Your name, as others will see it</FieldLabel>
        {/* With the pattern, the browser also refuses a name of only spaces, and points at the field. */}
        <Input
          size="xl"
          name="name"
          value={name}
          onChange={(event) => setName(event.target.value)}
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
      <FormButton primary disabled={isPending || picture.isShrinking} focusableWhenDisabled>
        {isPending ? (picture.isNew ? "Checking picture…" : "Creating…") : "Create profile"}
      </FormButton>
    </form>
  );
}
