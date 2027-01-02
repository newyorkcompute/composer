import { useEffect, useState } from "react";

const SHOW_COPIED_MS = 2000;

type CopyState = "ready" | "copied" | "failed";

/** Copies text, and says for a moment how that went. */
export function useCopy() {
  const [state, setState] = useState<CopyState>("ready");

  useEffect(() => {
    if (state === "ready") return;
    const timer = setTimeout(() => setState("ready"), SHOW_COPIED_MS);
    return () => clearTimeout(timer);
  }, [state]);

  async function copy(text: string) {
    const isCopied = await navigator.clipboard.writeText(text).then(
      () => true,
      () => false,
    );
    setState(isCopied ? "copied" : "failed");
    return isCopied;
  }

  return { state, copy };
}
