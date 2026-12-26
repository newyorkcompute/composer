"use client";

import { useActionState, useEffect } from "react";

import { FormButton, Problem } from "@/components/form-controls";

import { approve, type ConsentState } from "./actions";

export function OpenComposer({
  email,
  authorizationId,
  link: approvedLink,
}: {
  email: string;
  authorizationId: string;
  /** Set when this person has already let the app in before. */
  link?: string;
}) {
  const [state, action, approving] = useActionState<ConsentState, FormData>(approve, {});
  const link = approvedLink ?? state.link;

  // A redirect from the server would leave this page behind with nothing on it.
  useEffect(() => {
    if (link) window.location.assign(link);
  }, [link]);

  if (link) {
    return (
      <p>
        You&apos;re signed in as {email}. Go back to Composer, or{" "}
        <a href={link} className="underline underline-offset-4">
          open it from here
        </a>
        .
      </p>
    );
  }
  return (
    <form action={action} className="flex flex-col gap-4">
      <p>
        Composer on this computer will use the account <strong>{email}</strong>, with its plan and
        credits. Continue only if you just pressed Sign in there.
      </p>
      <input type="hidden" name="authorization_id" value={authorizationId} />
      <FormButton primary disabled={approving}>
        Continue
      </FormButton>
      <Problem id="consent-problem">{state.problem}</Problem>
    </form>
  );
}
