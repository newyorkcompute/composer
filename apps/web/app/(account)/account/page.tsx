import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";

import { Button, buttonLook } from "@/components/form-controls";
import { currentAccount } from "@/lib/account";
import { signInPath } from "@/lib/next-path";
import { creditsLeft, liveSubscription, planName, type Subscription } from "@/lib/plan";
import { TOP_UP } from "@/lib/stripe/catalog";
import { stripeSettings } from "@/lib/stripe/client";

import { buyCredits, openPortal, signOut } from "./actions";

export const metadata: Metadata = { title: "Your account" };

export default function AccountPage({ searchParams }: PageProps<"/account">) {
  return (
    <>
      <h1 className="text-3xl font-semibold tracking-tight">Your account</h1>
      <Suspense fallback={<p className="text-muted-foreground">Loading…</p>}>
        <AccountDetails searchParams={searchParams} />
      </Suspense>
    </>
  );
}

const day = (date: Date) =>
  date.toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "UTC" });
const count = (credits: number) => credits.toLocaleString("en-US");

function planStatus(subscription: Subscription | null) {
  if (!subscription) return "The full editor, free. A plan adds AI every month.";
  if (subscription.cancel_at) {
    return `Canceled. You keep it until ${day(subscription.cancel_at)}, then the free editor stays.`;
  }
  if (subscription.status !== "active") {
    return "Your last payment didn't go through, so AI is paused. Check your card to continue.";
  }
  return `Renews on ${day(subscription.current_period_end)}.`;
}

async function AccountDetails({ searchParams }: Pick<PageProps<"/account">, "searchParams">) {
  const account = await currentAccount();
  if (!account) redirect(signInPath("/account"));
  const [{ paid }, subscription, credits] = await Promise.all([
    searchParams,
    liveSubscription(account.id),
    creditsLeft(account.id),
  ]);
  const canPay = stripeSettings() !== null;
  return (
    <>
      {paid ? (
        <p role="status" className="rounded-xl border border-border px-5 py-4">
          Thank you. If your credits aren&apos;t here yet, reload this page in a minute.
        </p>
      ) : null}

      <section className="flex flex-col gap-4 rounded-xl bg-card p-6">
        <div>
          <h2 className="text-4xl font-semibold tabular-nums">
            {count(credits.total)} <span className="text-lg font-medium">AI credits left</span>
          </h2>
          {credits.bought > 0 ? (
            <p className="mt-1 text-muted-foreground">
              {count(credits.bought)} of them are ones you bought. Those don&apos;t run out.
            </p>
          ) : null}
        </div>
        {canPay && subscription?.status === "active" ? (
          <form action={buyCredits}>
            <Button className="w-full">
              Add {TOP_UP.credits} credits for ${TOP_UP.dollars}
            </Button>
          </form>
        ) : null}
      </section>

      <section className="flex flex-col gap-4 rounded-xl bg-card p-6">
        <div>
          <h2 className="text-lg font-semibold">{planName(subscription)}</h2>
          <p className="mt-1 text-muted-foreground">{planStatus(subscription)}</p>
        </div>
        {canPay ? <PlanButtons subscription={subscription} /> : null}
      </section>

      <div className="flex flex-col gap-4">
        <p className="break-words text-muted-foreground">Signed in as {account.email}</p>
        <form action={signOut}>
          <Button>Sign out</Button>
        </form>
      </div>
    </>
  );
}

function PlanButtons({ subscription }: { subscription: Subscription | null }) {
  if (!subscription) {
    return (
      <Link href="/account/plan" className={buttonLook(true)}>
        Choose a plan
      </Link>
    );
  }
  const active = subscription.status === "active";
  const canceled = subscription.cancel_at !== null;
  return (
    <form action={openPortal} className="flex flex-col gap-3">
      {active && !canceled ? (
        <Button name="page" value="change">
          Change plan
        </Button>
      ) : null}
      <Button name="page" value="home" primary={!active || canceled}>
        {canceled ? "Keep my plan" : "Card and receipts"}
      </Button>
      {canceled ? null : (
        <Button name="page" value="cancel">
          Cancel plan
        </Button>
      )}
    </form>
  );
}
