"use client";

import { useTransition, type ComponentProps } from "react";
import { Button } from "@composer/ui/components/button";

/** Runs a server action when it is clicked. */
export function ActionButton({
  action,
  ...props
}: Omit<ComponentProps<typeof Button>, "onClick" | "disabled"> & { action: () => Promise<void> }) {
  const [isPending, startTransition] = useTransition();
  return <Button disabled={isPending} focusableWhenDisabled onClick={() => startTransition(action)} {...props} />;
}
