"use client";

import { HeartIcon } from "lucide-react";
import { useOptimistic, useTransition } from "react";
import { Button } from "@composer/ui/components/button";

import { likeSong } from "@/app/(site)/songs/[id]/actions";

export function LikeButton({ songId, isLiked, count }: { songId: string; isLiked: boolean; count: number }) {
  const [shown, show] = useOptimistic({ isLiked, count });
  const [, startTransition] = useTransition();

  function toggle() {
    const next = !shown.isLiked;
    startTransition(async () => {
      show({ isLiked: next, count: shown.count + (next ? 1 : -1) });
      await likeSong(songId, next);
    });
  }

  return (
    <Button variant="outline" size="xl" aria-pressed={shown.isLiked} aria-label={`Like, ${shown.count}`} onClick={toggle}>
      <HeartIcon aria-hidden className={shown.isLiked ? "fill-danger text-danger" : undefined} />
      <span className="tabular-nums">{shown.count}</span>
    </Button>
  );
}
