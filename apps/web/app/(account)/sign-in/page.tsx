import type { Metadata } from "next";

import { AccountMain } from "@/components/AccountPage";
import { freeOffer, toDollars, type FreeOffer } from "@/lib/free-offer";
import { canSignUp } from "@/lib/new-users";

import { SignInForm } from "./sign-in-form";
import { SignInPicture } from "./sign-in-picture";

export const metadata: Metadata = {
  title: "Sign in",
  description: "Sign in to Composer, or make an account. New accounts get free credits for AI music and chat.",
};

const describeOffer = ({ credits, places }: FreeOffer) =>
  places === null
    ? `New here? You get ${credits} free AI credits.`
    : `New here? The first ${places} people get ${toDollars(credits)} in free AI credits.`;

export default async function SignInPage() {
  // The page is the same for everyone. It is made during the build, and again after each minute.
  const [isOpen, offer] = await Promise.all([canSignUp(), freeOffer()]);
  return (
    <AccountMain>
      <SignInForm
        canEmail={process.env.EMAIL_SIGN_IN === "on"}
        offer={isOpen ? describeOffer(offer) : null}
      />
      <SignInPicture />
    </AccountMain>
  );
}
