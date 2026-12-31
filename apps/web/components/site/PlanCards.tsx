import type { Route } from "next";
import Link from "next/link";
import { Button } from "@composer/ui/components/button";
import { FeatureList } from "@/components/site/FeatureList";
import { MainDownloadButton } from "@/components/site/MainDownloadButton";
import { downloadForNewUsers } from "@/lib/mac-download";
import { PLANS, type Plan } from "@/lib/plans";

export async function PlanCards() {
  const isOpen = (await downloadForNewUsers()) !== null;
  return (
    <div className="grid grid-cols-[repeat(auto-fit,minmax(min(290px,100%),1fr))] gap-(--panel-gap)">
      {PLANS.map((plan) => (
        <PlanCard key={plan.id} plan={plan} next={nextStep(plan, isOpen)} />
      ))}
    </div>
  );
}

/** What someone who wants this plan can do now. */
function nextStep({ id, name }: Plan, isOpen: boolean): "download" | { label: string; href: Route } {
  if (!isOpen) return { label: "Join the waitlist", href: "/#waitlist" };
  if (id === "free") return "download";
  return { label: `Get ${name}`, href: `/account/plan?plan=${id}` };
}

function PlanCard({ plan, next }: { plan: Plan; next: ReturnType<typeof nextStep> }) {
  const isMain = plan.id === "plus";
  const variant = isMain ? "default" : "outline";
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
      {next === "download" ? (
        <MainDownloadButton variant={variant} />
      ) : (
        <Button variant={variant} size="xl" render={<Link href={next.href} />}>
          {next.label}
        </Button>
      )}
      <FeatureList features={plan.features} />
    </section>
  );
}
