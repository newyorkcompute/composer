"use client";

import { Button } from "@/components/form-controls";

export default function AccountError({ reset }: { error: Error; reset: () => void }) {
  return (
    <>
      <h1 className="text-3xl font-semibold tracking-tight">That didn&apos;t work</h1>
      <p className="text-muted-foreground">Something went wrong on our side. Try again in a moment.</p>
      <Button type="button" primary onClick={reset}>
        Try again
      </Button>
    </>
  );
}
