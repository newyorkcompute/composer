"use client";

import type { ComponentProps } from "react";
import { Button } from "@composer/ui/components/button";
import { useCopy } from "@/components/use-copy";

interface CopyButtonProps extends Pick<ComponentProps<typeof Button>, "variant" | "aria-describedby"> {
  label: string;
  /** Asked for on the press, as the address of a page is only known in the browser. */
  text: () => string;
}

export function CopyButton({ label, text, ...props }: CopyButtonProps) {
  const { state, copy } = useCopy();
  return (
    <Button size="xl" onClick={() => void copy(text())} {...props}>
      <span aria-live="polite">{{ ready: label, copied: "Copied", failed: "Couldn’t copy" }[state]}</span>
    </Button>
  );
}
