import type { Metadata } from "next";

import { SignInForm } from "./sign-in-form";

export const metadata: Metadata = { title: "Sign in" };

export default function SignInPage() {
  // Read during the build, because the page is the same for everyone.
  return <SignInForm canEmail={process.env.EMAIL_SIGN_IN === "on"} />;
}
