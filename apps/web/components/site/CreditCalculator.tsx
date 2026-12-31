"use client";

import { useId, useState } from "react";
import { RadioChip, RadioChips } from "@composer/ui/components/radio-chips";
import { Slider } from "@composer/ui/components/slider";
import { estimateUse, PLANS, type PlanId } from "@/lib/plans";

const PAID_PLANS = PLANS.filter((plan) => plan.price > 0);

export function CreditCalculator() {
  const [planId, setPlanId] = useState<PlanId>("plus");
  const [musicPercent, setMusicPercent] = useState(50);
  const labelId = useId();
  const plan = PAID_PLANS.find((candidate) => candidate.id === planId) ?? PAID_PLANS[0];
  const { musicRequests, chatMessages } = estimateUse(plan.credits, musicPercent);

  return (
    <section
      aria-label="What a month looks like"
      className="grid grid-cols-[repeat(auto-fit,minmax(min(300px,100%),1fr))] items-center gap-x-12 gap-y-7 rounded-[14px] bg-card p-6"
    >
      <div className="flex flex-col gap-3.5">
        <h2 className="text-lg font-semibold">What a month looks like</h2>
        <RadioChips
          aria-label="Plan"
          className="gap-1 self-start rounded-full bg-(--color-bg-sunken) p-1"
          value={plan.id}
          onValueChange={(next) => next && setPlanId(next)}
        >
          {PAID_PLANS.map((option) => (
            <RadioChip
              key={option.id}
              value={option.id}
              className="h-12 cursor-pointer rounded-full bg-transparent px-6 text-base not-data-checked:text-foreground"
            >
              {option.name}
            </RadioChip>
          ))}
        </RadioChips>
        <div>
          <p id={labelId} className="text-muted-foreground">
            How you use your credits
          </p>
          <Slider
            size="lg"
            aria-labelledby={labelId}
            step={5}
            value={musicPercent}
            aria-valuetext={`${musicPercent}% music, ${100 - musicPercent}% chat`}
            onValueChange={(next) => setMusicPercent(next)}
          />
          <div className="flex justify-between text-sm text-muted-foreground">
            <span>All chat</span>
            <span>All music</span>
          </div>
        </div>
      </div>
      <div className="flex flex-col gap-3.5">
        <div className="grid grid-cols-2 gap-4">
          <Amount value={musicRequests} label="songs, parts or edits" />
          <Amount value={chatMessages} label="chat messages" />
        </div>
        <p className="text-sm text-muted-foreground">
          Estimates for Lyria 4 and Claude Opus 5.6. Smaller chat models use fewer credits.
        </p>
      </div>
    </section>
  );
}

/** `toLocaleString` would do, but its first call takes a phone long enough to delay the whole page. */
const withCommas = (value: number) => String(value).replace(/\B(?=(\d{3})+$)/g, ",");

function Amount({ value, label }: { value: number; label: string }) {
  return (
    <p>
      <span className="block text-[2.75rem] leading-tight font-semibold tracking-tight tabular-nums">
        {withCommas(value)}
      </span>
      <span className="text-muted-foreground">{label}</span>
    </p>
  );
}
