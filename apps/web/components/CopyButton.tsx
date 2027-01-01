"use client";

import { useEffect, useState, type ComponentProps } from "react";
import { Button } from "@composer/ui/components/button";

const SHOW_COPIED_MS = 2000;

interface CopyButtonProps extends Pick<ComponentProps<typeof Button>, "variant" | "aria-describedby"> {
  label: string;
  /** Asked for on the press, as the address of a page is only known in the browser. */
  text: () => string;
}

export function CopyButton({ label, text, ...props }: CopyButtonProps) {
  const [state, setState] = useState<"ready" | "copied" | "failed">("ready");

  useEffect(() => {
    if (state === "ready") return;
    const timer = setTimeout(() => setState("ready"), SHOW_COPIED_MS);
    return () => clearTimeout(timer);
  }, [state]);

  async function copy() {
    const isCopied = await navigator.clipboard.writeText(text()).then(
      () => true,
      () => false,
    );
    setState(isCopied ? "copied" : "failed");
  }

  return (
    <Button size="xl" onClick={() => void copy()} {...props}>
      <span aria-live="polite">{{ ready: label, copied: "Copied", failed: "Couldn’t copy" }[state]}</span>
    </Button>
  );
}
