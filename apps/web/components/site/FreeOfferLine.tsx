import Link from "next/link";
import { freeOffer, toDollars } from "@/lib/free-offer";

/** The pricing page's offer in one line, for beside the download. The link leads to its conditions. */
export async function FreeOfferLine({ className }: { className: string }) {
  const { credits, places } = await freeOffer();
  return (
    <p className={`text-pretty ${className}`}>
      Free, with{" "}
      <Link
        href="/pricing"
        className="underline decoration-muted-foreground/50 underline-offset-4 transition-colors hover:decoration-current"
      >
        {places === null ? `${credits} AI credits` : `${toDollars(credits)} in AI credits`}
      </Link>{" "}
      {places === null ? "to start." : `for the first ${places} people.`}
    </p>
  );
}
