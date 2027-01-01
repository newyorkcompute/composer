"use client";

import { useEffect, useState } from "react";
import { Button } from "@composer/ui/components/button";

const SHOW_COPIED_MS = 2000;

/** Copies the address of this page. */
export function ShareButton() {
  const [state, setState] = useState<"ready" | "copied" | "failed">("ready");

  useEffect(() => {
    if (state === "ready") return;
    const timer = setTimeout(() => setState("ready"), SHOW_COPIED_MS);
    return () => clearTimeout(timer);
  }, [state]);

  async function copy() {
    const isCopied = await navigator.clipboard.writeText(location.origin + location.pathname).then(
      () => true,
      () => false,
    );
    setState(isCopied ? "copied" : "failed");
  }

  return (
    <Button variant="outline" size="xl" onClick={() => void copy()}>
      <span aria-live="polite">{{ ready: "Copy link", copied: "Copied", failed: "Couldn’t copy" }[state]}</span>
    </Button>
  );
}
