import Link from "next/link";
import { Button } from "@composer/ui/components/button";
import { PLANS, type Plan } from "@/lib/plans";

export function PlanCards() {
  return (
    <div className="grid grid-cols-[repeat(auto-fit,minmax(min(290px,100%),1fr))] gap-(--panel-gap)">
      {PLANS.map((plan) => (
        <PlanCard key={plan.id} plan={plan} />
      ))}
    </div>
  );
}

function PlanCard({ plan }: { plan: Plan }) {
  const isMain = plan.id === "plus";
  const credits = plan.credits.toLocaleString("en-US");
  return (
    <section
      aria-label={plan.name}
      className={`flex flex-col gap-5 rounded-[14px] p-6 ${isMain ? "bg-popover" : "bg-card"}`}
    >
      <div className="flex flex-col gap-1.5">
        <h3 className="text-lg font-semibold">{plan.name}</h3>
        <p className="flex items-baseline gap-1.5">
          <span className="text-[2.75rem] leading-none font-semibold tracking-tight">
            ${plan.price}
          </span>
          {plan.price > 0 && <span className="text-muted-foreground">a month</span>}
        </p>
        <p className="mt-1.5 text-muted-foreground">
          {plan.price > 0 ? `${credits} credits every month` : `${credits} credits to try the AI`}
        </p>
      </div>
      <Button
        variant={isMain ? "default" : "outline"}
        size="xl"
        render={<Link href="/#waitlist" />}
      >
        Join the waitlist
      </Button>
      <ul className="flex flex-col gap-2.5">
        {plan.features.map((feature) => (
          <li key={feature} className="flex gap-2.5">
            <CheckMark />
            {feature}
          </li>
        ))}
      </ul>
    </section>
  );
}

function CheckMark() {
  return (
    <svg
      aria-hidden
      viewBox="0 0 16 16"
      className="mt-1 size-4 shrink-0 fill-none stroke-muted-foreground stroke-[1.75]"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M3 8.5l3.2 3.2L13 5" />
    </svg>
  );
}
