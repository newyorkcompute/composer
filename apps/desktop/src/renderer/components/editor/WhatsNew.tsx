"use client";

import { ChevronRight } from "lucide-react";

import { Button } from "@composer/ui/components/button";
import {
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
} from "@composer/ui/components/popover";
import type { UpdateNews } from "@/hooks/useUpdateNews";
import { WHATS_NEW } from "@/lib/whats-new";

/** One quiet line in the sidebar after an update, until someone opened it. */
export function WhatsNewLine({ news }: { news: UpdateNews }) {
  if (!news.isUnseen) return null;
  return (
    <div className="shrink-0 px-1.5 pb-1.5">
      <PopoverTrigger
        controller={news.card}
        variant="quiet"
        size="sm"
        className="w-full justify-start"
      >
        <span className="mx-1.75 size-1.5 shrink-0 rounded-full bg-(--color-news)" aria-hidden />
        <span className="min-w-0 flex-1 truncate text-left">New in {WHATS_NEW.version}</span>
        <ChevronRight className="size-3.5" aria-hidden />
      </PopoverTrigger>
    </div>
  );
}

/** What is new, beside the profile menu, wherever that is. */
export function WhatsNewCard({ news, browserOpen }: { news: UpdateNews; browserOpen: boolean }) {
  return (
    <Popover controller={news.card} onOpenChange={news.onCardOpenChange}>
      <PopoverContent
        anchor={browserOpen ? ".editor-browser-profile" : ".editor-footer-profile"}
        side={browserOpen ? "right" : "top"}
        align={browserOpen ? "end" : "start"}
        sideOffset={8}
        className="w-80"
      >
        <PopoverTitle>What’s new in Composer {WHATS_NEW.version}</PopoverTitle>
        <ul className="mt-2 flex list-disc flex-col gap-1 ps-4 text-sm text-pretty text-muted-foreground">
          {WHATS_NEW.points.map((point) => (
            <li key={point}>{point}</li>
          ))}
        </ul>
        <Button
          variant="outline"
          size="sm"
          className="mt-3"
          onClick={() => void window.composer.updates.openReleaseNotes()}
        >
          See all changes
        </Button>
      </PopoverContent>
    </Popover>
  );
}
