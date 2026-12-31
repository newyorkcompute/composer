import Link from "next/link";
import { Button } from "@composer/ui/components/button";
import { EmailForm } from "@/components/site/EmailForm";
import { FeatureList } from "@/components/site/FeatureList";
import { MainDownloadButton } from "@/components/site/MainDownloadButton";
import { toDollars, type FreeOffer } from "@/lib/free-offer";
import { downloadForNewUsers } from "@/lib/mac-download";
import { FREE_FEATURES } from "@/lib/plans";
import { TRIAL_CREDITS } from "@/lib/stripe/catalog";

const FEATURES = ["Lyria for music, no API keys", "GPT, Claude and Gemini for chat", ...FREE_FEATURES];

/** What new people get while no plans are on sale. */
export async function FreeOfferCards({ offer }: { offer: FreeOffer }) {
  const isOpen = (await downloadForNewUsers()) !== null;
  return (
    <div className="flex flex-col gap-3">
      <OfferCard offer={offer} isOpen={isOpen} />
      {/* Until then, people get more credits than they could ask for. */}
      {isOpen && offer.places === null ? <MoreCreditsCard /> : null}
    </div>
  );
}

function OfferCard({ offer: { credits, places }, isOpen }: { offer: FreeOffer; isOpen: boolean }) {
  return (
    <section
      aria-labelledby="free-offer"
      className="grid gap-x-16 gap-y-8 rounded-[14px] bg-card p-6 sm:p-8 md:grid-cols-2"
    >
      <div className="flex flex-col items-start gap-6">
        <div className="flex flex-col gap-3">
          <h2 id="free-offer" className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
            <span className="text-[2.75rem] leading-none font-semibold tracking-tight">
              {places === null ? credits : toDollars(credits)}
            </span>
            <span className="text-lg font-semibold">
              {places === null ? "free AI credits" : "of AI credits, free"}
            </span>
          </h2>
          <p className="max-w-[40ch] text-pretty text-muted-foreground">
            {places === null
              ? "For everyone who signs in for the first time. No card needed."
              : `For the first ${places} people who sign in. No card needed. After that, new accounts get ${TRIAL_CREDITS} credits.`}
          </p>
        </div>
        {isOpen ? (
          <MainDownloadButton />
        ) : (
          <Button size="xl" render={<Link href="/#waitlist" />}>
            Join the waitlist
          </Button>
        )}
      </div>
      <FeatureList features={FEATURES} />
    </section>
  );
}

function MoreCreditsCard() {
  return (
    <section
      aria-labelledby="more-credits"
      className="grid gap-x-16 gap-y-6 rounded-[14px] bg-card p-6 sm:p-8 md:grid-cols-2"
    >
      <div className="flex flex-col gap-1.5">
        <h2 id="more-credits" className="text-lg font-semibold">
          Want more credits?
        </h2>
        <p className="max-w-[40ch] text-pretty text-muted-foreground">
          Leave your email, and we’ll write when we can give you more.
        </p>
      </div>
      <EmailForm list="credits" />
    </section>
  );
}
