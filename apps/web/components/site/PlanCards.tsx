import Link from "next/link";
import { Button } from "@composer/ui/components/button";
import { HomeDownloadLink } from "@/components/site/HomeDownloadLink";
import { downloadForNewUsers } from "@/lib/mac-download";
import { PLANS, type Plan } from "@/lib/plans";

export async function PlanCards({ canPay }: { canPay: boolean }) {
  const isOpen = (await downloadForNewUsers()) !== null;
  return (
    <div className="grid grid-cols-[repeat(auto-fit,minmax(min(290px,100%),1fr))] gap-(--panel-gap)">
      {PLANS.map((plan) => (
        <PlanCard key={plan.id} plan={plan} next={nextStep(plan, isOpen, canPay)} />
      ))}
    </div>
  );
}

/** What someone who wants this plan can do now, or null if they have to wait. */
function nextStep({ id, name }: Plan, isOpen: boolean, canPay: boolean) {
  if (!isOpen) return { label: "Join the waitlist", href: "/#waitlist" } as const;
  if (id === "free") return { label: "Download for Mac", href: "/#download" } as const;
  return canPay ? ({ label: `Get ${name}`, href: `/account/plan?plan=${id}` } as const) : null;
}

function PlanCard({ plan, next }: { plan: Plan; next: ReturnType<typeof nextStep> }) {
  const isMain = plan.id === "plus";
  const credits = plan.credits.toLocaleString("en-US");
  return (
    <section
      aria-label={plan.name}
      className={`flex flex-col gap-5 rounded-[14px] p-6 ${isMain ? "bg-popover" : "bg-card"}`}
    >
      <div className="flex flex-col gap-1.5">
        <h2 className="text-lg font-semibold">{plan.name}</h2>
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
      {next ? (
        <Button
          variant={isMain ? "default" : "outline"}
          size="xl"
          render={next.href === "/#download" ? <HomeDownloadLink /> : <Link href={next.href} />}
        >
          {next.label}
        </Button>
      ) : (
        <p className="flex min-h-11 items-center pointer-fine:min-h-9 text-muted-foreground">Coming soon</p>
      )}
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
