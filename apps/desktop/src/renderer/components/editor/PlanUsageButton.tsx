"use client";

import { Button } from "@composer/ui/components/button";
import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverTitle,
  PopoverTrigger,
} from "@composer/ui/components/popover";

/** Says that the user's ChatGPT plan pays for chat, and leads to what is left of it. */
export function PlanUsageButton() {
  return (
    <Popover>
      <PopoverTrigger variant="quiet" size="xs" aria-label="Using ChatGPT plan">
        ChatGPT plan
      </PopoverTrigger>
      <PopoverContent side="top" align="end" className="w-60">
        <PopoverTitle>Using ChatGPT plan</PopoverTitle>
        <PopoverDescription>
          Chat counts toward what your plan includes. You can limit what Composer may use in
          ChatGPT’s settings. Music is paid for separately.
        </PopoverDescription>
        <Button
          size="sm"
          variant="outline"
          className="mt-3"
          onClick={() => void window.composer.chatGpt.openUsage()}
        >
          Manage usage
        </Button>
      </PopoverContent>
    </Popover>
  );
}
