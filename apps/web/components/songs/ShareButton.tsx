"use client";

import { CopyButton } from "@/components/CopyButton";

/** Copies the address of this page. */
export function ShareButton() {
  return <CopyButton variant="outline" label="Copy link" text={() => location.origin + location.pathname} />;
}
