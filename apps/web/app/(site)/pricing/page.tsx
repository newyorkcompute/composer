import type { Metadata } from "next";
import { CreditCalculator } from "@/components/site/CreditCalculator";
import { PlanCards } from "@/components/site/PlanCards";
import { Questions } from "@/components/site/Questions";
import { stripeSettings } from "@/lib/stripe/client";

export const metadata: Metadata = {
  title: "Pricing",
  description: "Composer’s editor is free. Plans with AI credits start at $20 a month.",
};

export default function PricingPage() {
  // The page is made again after each minute, so a setting that was missing during the build shows up.
  const canPay = stripeSettings() !== null;
  return (
    <main
      id="content"
      className="site-width flex flex-col gap-[clamp(72px,9vw,128px)] pt-[clamp(40px,6vw,88px)]"
    >
      <div className="flex flex-col gap-10">
        <div className="flex flex-col gap-3">
          <h1 className="page-title">Start free. Add AI when you need it.</h1>
          <p className="max-w-[60ch] text-lg text-pretty text-muted-foreground">
            Credits pay for music and chat.
            {canPay ? null : " Plus and Pro aren’t on sale yet, and their prices may change."}
          </p>
        </div>
        <div className="flex flex-col gap-3">
          <PlanCards canPay={canPay} />
          <CreditCalculator />
        </div>
      </div>
      <section className="grid gap-x-16 gap-y-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
        <h2 className="section-title">Questions</h2>
        <Questions />
      </section>
    </main>
  );
}
