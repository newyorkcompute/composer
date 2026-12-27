"use client";

import { useId, useState } from "react";
import { Button } from "@composer/ui/components/button";
import { estimateUse, PLANS, type PlanId } from "@/lib/plans";

const PAID_PLANS = PLANS.filter((plan) => plan.price > 0);

export function CreditCalculator() {
  const [planId, setPlanId] = useState<PlanId>("plus");
  const [musicPercent, setMusicPercent] = useState(50);
  const sliderId = useId();
  const plan = PAID_PLANS.find((candidate) => candidate.id === planId) ?? PAID_PLANS[0];
  const { musicRequests, chatMessages } = estimateUse(plan.credits, musicPercent);

  return (
    <section
      aria-label="What a month looks like"
      className="grid grid-cols-[repeat(auto-fit,minmax(min(300px,100%),1fr))] items-center gap-x-12 gap-y-7 rounded-[14px] bg-card p-6"
    >
      <div className="flex flex-col gap-3.5">
        <h3 className="text-lg font-semibold">What a month looks like</h3>
        <div
          role="group"
          aria-label="Plan"
          className="flex gap-1 self-start rounded-[10px] bg-(--color-bg-sunken) p-1"
        >
          {PAID_PLANS.map((option) => (
            <Button
              key={option.id}
              variant={option.id === plan.id ? "default" : "ghost"}
              size="xl"
              aria-pressed={option.id === plan.id}
              onClick={() => setPlanId(option.id)}
            >
              {option.name}
            </Button>
          ))}
        </div>
        <div>
          <label htmlFor={sliderId} className="text-muted-foreground">
            How you use your credits
          </label>
          <input
            id={sliderId}
            type="range"
            min={0}
            max={100}
            step={5}
            value={musicPercent}
            aria-valuetext={`${musicPercent}% music, ${100 - musicPercent}% chat`}
            onChange={(event) => setMusicPercent(event.target.valueAsNumber)}
            className="h-11 w-full accent-primary"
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
          Estimates for Lyria 4 and GPT-6.2 Sol. Bigger chat models use more credits.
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
