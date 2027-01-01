import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";

import { Avatar } from "@composer/ui/components/avatar";
import { toCredits } from "@composer/cloud/credits";

import { AccountHeading, AccountMain } from "@/components/AccountPage";
import { Loading } from "@/components/Page";
import { AccountSkeleton } from "@/components/AccountSkeleton";
import { DeleteAccountButton } from "@/components/DeleteAccountButton";
import { DownloadForMac } from "@/components/site/DownloadForMac";
import { FormButton, PrimaryLink } from "@/components/form-controls";
import { currentAccount } from "@/lib/account";
import { creditBalance } from "@/lib/ai/metering";
import { signInPath } from "@/lib/next-path";
import { macDownload } from "@/lib/mac-download";
import { liveSubscription, planName, type Subscription } from "@/lib/plan";
import { TOP_UP } from "@/lib/stripe/catalog";
import { personPath } from "@/lib/songs/handles";
import { profileOf } from "@/lib/songs/profiles";
import { songsAreOn } from "@/lib/songs/settings";
import { stripeSettings } from "@/lib/stripe/client";

import { buyCredits, openPortal, signOut } from "./actions";

export const metadata: Metadata = { title: "Your account", robots: { index: false } };

export default async function AccountPage({ searchParams }: PageProps<"/account">) {
  // The same for everyone, so it is there at once. Only what is about this person has to load.
  const download = await macDownload();
  return (
    <AccountMain>
      <AccountHeading title="Your account" />
      <Suspense>
        <PaymentThanks searchParams={searchParams} />
      </Suspense>
      <MacApp download={download} />
      <Loading shapes={<AccountSkeleton />}>
        <AccountDetails />
      </Loading>
    </AccountMain>
  );
}

async function PaymentThanks({ searchParams }: Pick<PageProps<"/account">, "searchParams">) {
  const { paid } = await searchParams;
  return paid ? (
    <p role="status" className="rounded-xl border border-border px-5 py-4">
      Thank you for your payment. New credits can take a minute to appear.
    </p>
  ) : null;
}

const day = (date: Date) =>
  date.toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "UTC" });
const credits = (micros: number) => toCredits(micros).toLocaleString("en-US");

function planStatus(subscription: Subscription | null, canPay: boolean) {
  if (!subscription) {
    return `The full editor, free. ${canPay ? "A plan adds AI every month." : "We’re still working out paid plans."}`;
  }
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

async function AccountDetails() {
  const account = await currentAccount();
  if (!account) redirect(signInPath("/account"));
  const [subscription, balance, profile] = await Promise.all([
    liveSubscription(account.id),
    creditBalance(account.id),
    songsAreOn() ? profileOf(account.id) : null,
  ]);
  const canPay = stripeSettings() !== null;
  return (
    <>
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
          <p className="mt-1 text-muted-foreground">
            They pay for music and chat in Composer.
          </p>
          <Link
            href="/pricing"
            className="mt-2 inline-flex min-h-11 items-center underline underline-offset-4"
          >
            See what credits buy
          </Link>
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
          <p className="mt-1 text-muted-foreground">{planStatus(subscription, canPay)}</p>
        </div>
        {canPay ? <PlanButtons subscription={subscription} /> : null}
      </section>

      {songsAreOn() && (
        <section className="flex flex-col gap-2 rounded-xl bg-card p-6">
          <h2 className="text-lg font-semibold">Your profile</h2>
          <p className="text-muted-foreground">Your songs, picture and a few words about you, for everyone to see.</p>
          <div className="flex flex-wrap gap-x-6">
            <Link
              href={profile ? personPath(profile.handle) : "/profile"}
              className="inline-flex min-h-11 items-center underline underline-offset-4"
            >
              {profile ? "Open your profile" : "Create your profile"}
            </Link>
            <Link href="/following" className="inline-flex min-h-11 items-center underline underline-offset-4">
              New songs from people you follow
            </Link>
          </div>
        </section>
      )}

      <div className="flex flex-col items-center gap-4 text-center">
        <Avatar name={account.email} picture={account.picture} className="size-14 text-xl" />
        <p className="max-w-full break-words text-muted-foreground">Signed in as {account.email}</p>
        <form action={signOut}>
          <FormButton>Sign out</FormButton>
        </form>
        <DeleteAccountButton plan={subscription ? planName(subscription) : undefined} />
      </div>
    </>
  );
}

/** What to do next: everything else happens in the app. */
function MacApp({ download }: { download: string | null }) {
  if (!download) {
    return (
      <section className="flex flex-col gap-1 rounded-xl bg-card p-6">
        <h2 className="text-lg font-semibold">Composer for Mac is coming soon</h2>
        <p className="text-muted-foreground">
          Your account and credits are ready. You&apos;ll download the app here.
        </p>
      </section>
    );
  }
  return (
    <section className="flex flex-col gap-4 rounded-xl bg-card p-6">
      <h2 className="text-lg font-semibold">Get Composer for Mac</h2>
      <DownloadForMac url={download} />
    </section>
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
