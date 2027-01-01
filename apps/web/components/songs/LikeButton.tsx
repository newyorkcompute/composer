"use client";

import { HeartIcon } from "lucide-react";
import { useOptimistic, useTransition } from "react";
import { Button } from "@composer/ui/components/button";

import { likeSong } from "@/app/(site)/songs/[id]/actions";

export function LikeButton({
  songId,
  title,
  isLiked,
  count,
  quiet = false,
  waits = false,
}: {
  songId: string;
  /** Where several songs are on the page. */
  title?: string;
  isLiked: boolean;
  count: number;
  quiet?: boolean;
  /** Ignores clicks until we know whether the viewer likes the song. */
  waits?: boolean;
}) {
  const [shown, show] = useOptimistic({ isLiked, count });
  const [, startTransition] = useTransition();

  const name = title ? `Like ${title}` : "Like";

  function toggle() {
    const next = !shown.isLiked;
    startTransition(async () => {
      show({ isLiked: next, count: shown.count + (next ? 1 : -1) });
      await likeSong(songId, next);
    });
  }

  return (
    <Button
      variant={quiet ? "quiet" : "outline"}
      size="xl"
      className={quiet ? "-ms-4" : undefined}
      aria-pressed={shown.isLiked}
      aria-label={`${name}, ${shown.count}`}
      inert={waits}
      onClick={toggle}
    >
      <HeartIcon aria-hidden className={shown.isLiked ? "fill-danger text-danger" : undefined} />
      <span className="tabular-nums">{shown.count}</span>
    </Button>
  );
}
