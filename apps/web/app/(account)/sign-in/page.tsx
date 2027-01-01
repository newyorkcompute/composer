import type { Metadata } from "next";

import { canSignUp } from "@/lib/new-users";

import { SignInForm } from "./sign-in-form";

export const metadata: Metadata = {
  title: "Sign in",
  description: "Sign in to Composer, or make an account. New accounts get free credits for AI music and chat.",
};

export default async function SignInPage() {
  // The page is the same for everyone. It is made during the build, and again after each minute.
  return <SignInForm canEmail={process.env.EMAIL_SIGN_IN === "on"} isOpen={await canSignUp()} />;
}
