import { Download } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";

import { Avatar } from "@composer/ui/components/avatar";
import { Button, buttonVariants } from "@composer/ui/components/button";
import { cn } from "@composer/ui/lib/utils";
import { toCredits } from "@composer/cloud/credits";

import { AccountHeading } from "@/components/AccountPage";
import { FormButton, PrimaryLink } from "@/components/form-controls";
import { currentAccount } from "@/lib/account";
import { creditBalance } from "@/lib/ai/metering";
import { signInPath } from "@/lib/next-path";
import { macDownload, type MacDownload } from "@/lib/mac-download";
import { liveSubscription, planName, type Subscription } from "@/lib/plan";
import { TOP_UP } from "@/lib/stripe/catalog";
import { stripeSettings } from "@/lib/stripe/client";

import { buyCredits, openPortal, signOut } from "./actions";

export const metadata: Metadata = { title: "Your account" };

export default function AccountPage({ searchParams }: PageProps<"/account">) {
  return (
    <>
      <AccountHeading title="Your account" />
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
  const [{ paid }, subscription, balance, download] = await Promise.all([
    searchParams,
    liveSubscription(account.id),
    creditBalance(account.id),
    macDownload(),
  ]);
  const canPay = stripeSettings() !== null;
  return (
    <>
      {paid ? (
        <p role="status" className="rounded-xl border border-border px-5 py-4">
          Thank you for your payment. New credits can take a minute to appear.
        </p>
      ) : null}

      <MacApp download={download} />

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
          <p className="mt-1 text-muted-foreground">{planStatus(subscription)}</p>
        </div>
        {canPay ? (
          <PlanButtons subscription={subscription} />
        ) : (
          <Button variant="outline" size="xl" render={<Link href="/pricing" />}>
            See plans
          </Button>
        )}
      </section>

      <div className="flex flex-col items-center gap-4 text-center">
        <Avatar name={account.email} picture={account.picture} className="size-14 text-xl" />
        <p className="max-w-full break-words text-muted-foreground">Signed in as {account.email}</p>
        <form action={signOut}>
          <FormButton>Sign out</FormButton>
        </form>
      </div>
    </>
  );
}

/** What to do next: everything else happens in the app. */
function MacApp({ download }: { download: MacDownload }) {
  if (download.kind !== "published") {
    const isUnpublished = download.kind === "unpublished";
    return (
      <section className="flex flex-col gap-1 rounded-xl bg-card p-6">
        <h2 className="text-lg font-semibold">
          {isUnpublished ? "Composer for Mac is coming soon" : "Get Composer for Mac"}
        </h2>
        <p className="text-muted-foreground">
          {isUnpublished
            ? "Your account and credits are ready. You'll download the app here."
            : "We can't load the download right now. Reload this page in a minute."}
        </p>
      </section>
    );
  }
  return (
    <section className="flex flex-col gap-4 rounded-xl bg-card p-6">
      <div>
        <h2 className="text-lg font-semibold">Get Composer for Mac</h2>
        <p className="mt-1 text-muted-foreground">For Macs with an Apple chip, M1 or later.</p>
      </div>
      <a href={download.url} className={cn(buttonVariants({ size: "xl" }))}>
        <Download aria-hidden className="size-5" />
        Download for Mac
      </a>
      <ol className="flex list-decimal flex-col gap-2 ps-5 text-muted-foreground">
        <li>Open the file you downloaded. A window with the Composer icon appears.</li>
        <li>In that window, drag the Composer icon into Applications.</li>
        <li>
          Open Composer from Applications. macOS blocks it the first time, so click Done, then{" "}
          <strong className="font-medium text-foreground">Open Anyway</strong> in System Settings,
          under Privacy &amp; Security.
        </li>
        <li>In Composer, open Settings and sign in to use your credits.</li>
      </ol>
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
