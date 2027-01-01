import type { Metadata } from "next";
import { Page } from "@/components/Page";
import { CreditCalculator } from "@/components/site/CreditCalculator";
import { FreeOfferCards } from "@/components/site/FreeOfferCards";
import { PlanCards } from "@/components/site/PlanCards";
import { Questions } from "@/components/site/Questions";
import { freeOffer } from "@/lib/free-offer";
import { stripeSettings } from "@/lib/stripe/client";

export const metadata: Metadata = {
  title: "Pricing",
  description: "Composer’s editor is free, and new accounts get free AI credits. No card needed.",
};

export default async function PricingPage() {
  // The page is made again after each minute, so a setting that was missing during the build shows up.
  const offer = stripeSettings() ? null : await freeOffer();
  return (
    <Page className="site-width flex flex-col gap-[clamp(72px,9vw,128px)] pt-[clamp(40px,6vw,88px)]">
      {offer ? (
        <div className="flex flex-col gap-10">
          <Heading
            title="Free while we’re getting started"
            text="The editor is free, and you get credits for AI music and chat. We’re still working out paid plans."
          />
          <FreeOfferCards offer={offer} />
        </div>
      ) : (
        <div className="flex flex-col gap-10">
          <Heading title="Start free. Add AI when you need it." text="Credits pay for music and chat." />
          <div className="flex flex-col gap-3">
            <PlanCards />
            <CreditCalculator />
          </div>
        </div>
      )}
      <section className="grid gap-x-16 gap-y-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
        <h2 className="section-title">Questions</h2>
        <Questions offer={offer} />
      </section>
    </Page>
  );
}

function Heading({ title, text }: { title: string; text: string }) {
  return (
    <div className="flex flex-col gap-3">
      <h1 className="page-title">{title}</h1>
      <p className="max-w-[60ch] text-lg text-pretty text-muted-foreground">{text}</p>
    </div>
  );
}
