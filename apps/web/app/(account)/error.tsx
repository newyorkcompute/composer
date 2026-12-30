"use client";

import { useEffect } from "react";

import { FormButton } from "@/components/form-controls";

export default function AccountError({ error, reset }: { error: Error; reset: () => void }) {
  // This page catches the error, so instrumentation-client.ts would not hear of it.
  useEffect(() => reportError(error), [error]);
  return (
    <>
      <h1 className="text-3xl font-semibold tracking-tight">That didn&apos;t work</h1>
      <p className="text-muted-foreground">Something went wrong on our side. Try again in a moment.</p>
      <FormButton type="button" primary onClick={reset}>
        Try again
      </FormButton>
    </>
  );
}
