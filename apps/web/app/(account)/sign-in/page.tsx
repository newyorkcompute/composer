import type { Metadata } from "next";

import { canSignUp } from "@/lib/new-users";
import { offersChatGpt } from "@/lib/sign-in-ways";

import { SignInForm } from "./sign-in-form";

export const metadata: Metadata = { title: "Sign in" };

export default async function SignInPage() {
  // The page is the same for everyone. It is made during the build, and again after each minute.
  return (
    <SignInForm
      canEmail={process.env.EMAIL_SIGN_IN === "on"}
      canChatGpt={offersChatGpt()}
      isOpen={await canSignUp()}
    />
  );
}
