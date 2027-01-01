"use client";

import { useOptimistic, useState, useTransition } from "react";
import { Button } from "@composer/ui/components/button";

import { followPerson } from "@/app/(site)/people/[handle]/actions";

export function FollowButton({
  person: { handle, name },
  isFollowed,
  size = "xl",
  onChange,
}: {
  person: { handle: string; name: string };
  isFollowed: boolean;
  size?: "xl" | "sm";
  /** For a list that the page doesn't refresh. */
  onChange?: (isFollowed: boolean) => void;
}) {
  const [shown, show] = useOptimistic(isFollowed);
  const [problem, setProblem] = useState<string>();
  const [, startTransition] = useTransition();

  function toggle() {
    const next = !shown;
    startTransition(async () => {
      show(next);
      const wrong = await followPerson(handle, next);
      startTransition(() => {
        setProblem(wrong);
        if (!wrong) onChange?.(next);
      });
    });
  }

  return (
    <span className="flex flex-col items-start gap-1">
      <Button
        variant={shown ? "outline" : "default"}
        size={size}
        className="min-w-26 rounded-full"
        onClick={toggle}
      >
        {shown ? "Following" : "Follow"}
        <span className="sr-only"> {name}</span>
      </Button>
      {problem && (
        <span role="alert" className="text-sm text-danger">
          {problem}
        </span>
      )}
    </span>
  );
}
