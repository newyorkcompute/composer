"use client";

import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverTitle,
  PopoverTrigger,
} from "@composer/ui/components/popover";
import { formatUsd, hasCost, type SessionCost } from "../../../shared/session-cost";

/** What the chat and music models have cost for this song. Hidden until something was paid for. */
export function SessionCostButton({ cost }: { cost: SessionCost }) {
  if (!hasCost(cost)) return null;
  const { chatUsd, musicUsd, hasUnpriced } = cost;
  const total = `${formatUsd(chatUsd + musicUsd)}${hasUnpriced ? "+" : ""}`;
  return (
    <Popover>
      <PopoverTrigger variant="quiet" size="xs" aria-label={`AI cost: ${total}`}>
        <span className="tabular-nums">{total}</span>
      </PopoverTrigger>
      <PopoverContent side="top" align="end" className="w-60">
        <PopoverTitle>AI cost of this song</PopoverTitle>
        <dl className="my-2 grid grid-cols-[1fr_auto] gap-y-1 text-xs tabular-nums">
          <dt>Chat models</dt>
          <dd>{formatUsd(chatUsd)}</dd>
          <dt>Music models</dt>
          <dd>{formatUsd(musicUsd)}</dd>
        </dl>
        <PopoverDescription>
          Estimated from list prices.
          {hasUnpriced && " Some requests have no published price, so the real cost is higher."}
        </PopoverDescription>
      </PopoverContent>
    </Popover>
  );
}
