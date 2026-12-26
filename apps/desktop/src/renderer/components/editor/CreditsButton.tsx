"use client";

import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverTitle,
  PopoverTrigger,
} from "@composer/ui/components/popover";

/** What is left to pay for AI with. Hidden while our server can't say. */
export function CreditsButton({ credits }: { credits: number | null }) {
  if (credits === null) return null;
  const amount = `${credits.toLocaleString("en")} ${credits === 1 ? "credit" : "credits"}`;
  return (
    <Popover>
      <PopoverTrigger variant="quiet" size="xs" aria-label={`Composer credits: ${amount} left`}>
        <span className="tabular-nums">{amount}</span>
      </PopoverTrigger>
      <PopoverContent side="top" align="end" className="w-60">
        <PopoverTitle>{amount} left</PopoverTitle>
        <PopoverDescription>
          Chat and Lyria use your Composer credits. A song takes 10, and a chat message usually a
          few. Requests that fail are free.
        </PopoverDescription>
      </PopoverContent>
    </Popover>
  );
}
