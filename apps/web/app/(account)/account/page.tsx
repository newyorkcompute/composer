import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";

import { toCredits } from "@composer/cloud/credits";

import { FormButton, PrimaryLink } from "@/components/form-controls";
import { currentAccount } from "@/lib/account";
import { creditBalance } from "@/lib/ai/metering";
import { signInPath } from "@/lib/next-path";
import { liveSubscription, planName, type Subscription } from "@/lib/plan";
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
const credits = (micros: number) => toCredits(micros).toLocaleString("en-US");

function planStatus(subscription: Subscription | null) {
  if (!subscription) return "The full editor, free. A plan adds AI every month.";
  if (!subscription.paid) {
    const next = subscription.endsAt
      ? `Your plan is canceled and ends on ${day(subscription.endsAt)}.`
      : "Check your card to continue.";
    return `Your last payment didn't go through, so AI is paused. ${next}`;
  }
  if (subscription.endsAt) {
    return `Canceled. You keep it until ${day(subscription.endsAt)}, then the free editor stays.`;
  }
  return `Renews on ${day(subscription.renewsAt)}.`;
}

async function AccountDetails({ searchParams }: Pick<PageProps<"/account">, "searchParams">) {
  const account = await currentAccount();
  if (!account) redirect(signInPath("/account"));
  const [{ paid }, subscription, balance] = await Promise.all([
    searchParams,
    liveSubscription(account.id),
    creditBalance(account.id),
  ]);
  const canPay = stripeSettings() !== null;
  return (
    <>
      {paid ? (
        <p role="status" className="rounded-xl border border-border px-5 py-4">
          Thank you for your payment. New credits can take a minute to appear.
        </p>
      ) : null}

      <section className="flex flex-col gap-4 rounded-xl bg-card p-6">
        <div>
          <h2 className="text-4xl font-semibold tabular-nums">
            {credits(balance.totalMicros)} <span className="text-lg font-medium">AI credits left</span>
          </h2>
          {toCredits(balance.topUpMicros) > 0 ? (
            <p className="mt-1 text-muted-foreground">
              {credits(balance.topUpMicros)} of them are ones you bought. Those don&apos;t run out.
            </p>
          ) : null}
        </div>
        {canPay && subscription?.paid ? (
          <form action={buyCredits}>
            <FormButton className="w-full">
              Add {TOP_UP.credits} credits for ${TOP_UP.dollars}
            </FormButton>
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
          <FormButton>Sign out</FormButton>
        </form>
      </div>
    </>
  );
}

function PlanButtons({ subscription }: { subscription: Subscription | null }) {
  if (!subscription) {
    return <PrimaryLink href="/account/plan">Choose a plan</PrimaryLink>;
  }
  const { paid } = subscription;
  const canceled = subscription.endsAt !== null;
  return (
    <form action={openPortal} className="flex flex-col gap-3">
      {paid && !canceled ? (
        <FormButton name="page" value="change">
          Change plan
        </FormButton>
      ) : null}
      <FormButton name="page" value="home" primary={!paid || canceled}>
        {canceled ? "Keep my plan" : "Card and receipts"}
      </FormButton>
      {canceled ? null : (
        <FormButton name="page" value="cancel">
          Cancel plan
        </FormButton>
      )}
    </form>
  );
}
