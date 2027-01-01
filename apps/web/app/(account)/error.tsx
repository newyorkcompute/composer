"use client";

import { useEffect } from "react";

import { AccountHeading, AccountMain } from "@/components/AccountPage";
import { FormButton } from "@/components/form-controls";

export default function AccountError({ error, reset }: { error: Error; reset: () => void }) {
  // This page catches the error, so instrumentation-client.ts would not hear of it.
  useEffect(() => reportError(error), [error]);
  return (
    <AccountMain>
      <AccountHeading title="That didn't work">
        Something went wrong on our side. Try again in a moment.
      </AccountHeading>
      <FormButton type="button" primary onClick={reset}>
        Try again
      </FormButton>
    </AccountMain>
  );
}
