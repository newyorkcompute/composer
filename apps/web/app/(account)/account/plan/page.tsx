import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Skeleton } from "@composer/ui/components/skeleton";

import { AccountHeading, AccountMain } from "@/components/AccountPage";
import { Loading } from "@/components/Page";
import { FormButton } from "@/components/form-controls";
import { currentAccount } from "@/lib/account";
import { signInPath } from "@/lib/next-path";
import { hasHadPlan, liveSubscription } from "@/lib/plan";
import { isPaidPlan, PLANS, type PaidPlan } from "@/lib/stripe/catalog";
import { stripeSettings } from "@/lib/stripe/client";

import { choosePlan } from "../actions";

export const metadata: Metadata = { title: "Choose a plan", robots: { index: false } };

export default function PlanPage({ searchParams }: PageProps<"/account/plan">) {
  return (
    <AccountMain>
      <AccountHeading title="Choose a plan" />
      <Loading shapes={<PlanShapes />}>
        <PlanForm searchParams={searchParams} />
      </Loading>
    </AccountMain>
  );
}

/** The two plans, the button and the text under it. */
function PlanShapes() {
  return (
    <div role="status" aria-label="Loading the plans" className="flex flex-col gap-6">
      <div className="flex flex-col gap-3">
        <Skeleton className="h-22.5 w-full rounded-xl" />
        <Skeleton className="h-22.5 w-full rounded-xl" />
      </div>
      <Skeleton className="h-11 w-full rounded-full pointer-fine:h-9" />
      <Skeleton className="h-4 w-full" />
    </div>
  );
}

/** The pricing page links here with ?plan=pro, also for people who still have to sign in. */
async function PlanForm({ searchParams }: Pick<PageProps<"/account/plan">, "searchParams">) {
  const { plan } = await searchParams;
  const chosen: PaidPlan = isPaidPlan(plan) ? plan : "plus";
  const account = await currentAccount();
  if (!account) redirect(signInPath(`/account/plan?plan=${chosen}`));
  if (await liveSubscription(account.id)) redirect("/account");
  if (!stripeSettings()) return <p>We’re still working out paid plans, so there is nothing to choose yet.</p>;

  const canUseCode = !(await hasHadPlan(account.id));
  return (
    <form action={choosePlan} className="flex flex-col gap-6">
      <fieldset className="flex flex-col gap-3">
        <legend className="sr-only">Plan</legend>
        {(["plus", "pro"] as const).map((id) => (
          <label
            key={id}
            className="flex cursor-pointer items-center gap-4 rounded-xl border border-border bg-card p-5 has-checked:border-primary has-focus-visible:ring-2 has-focus-visible:ring-ring"
          >
            {/* eslint-disable-next-line no-restricted-syntax -- a radio works before the page's code loads */}
            <input
              type="radio"
              name="plan"
              value={id}
              defaultChecked={id === chosen}
              className="size-5 accent-primary"
            />
            <span className="flex flex-1 flex-col">
              <span className="font-semibold">{PLANS[id].name}</span>
              <span className="text-muted-foreground">
                {PLANS[id].credits.toLocaleString("en-US")} credits every month
              </span>
            </span>
            <span className="text-right">
              <span className="text-xl font-semibold">${PLANS[id].dollars}</span>
              <span className="block text-sm text-muted-foreground">a month</span>
            </span>
          </label>
        ))}
      </fieldset>
      <FormButton primary>Continue to payment</FormButton>
      <p className="text-sm text-muted-foreground">
        Stripe takes the payment, so Composer never sees your card. Any tax is added there
        {canUseCode ? ", and you can enter a promo code" : ""}. Cancel any time.
        By continuing, you agree to the{" "}
        <Link href="/terms" className="underline underline-offset-4">
          Terms
        </Link>
        .
      </p>
    </form>
  );
}
