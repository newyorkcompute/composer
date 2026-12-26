import type { Metadata } from "next";
import { Suspense } from "react";

import { safeNextPath } from "@/lib/next-path";

import { SignInForm, SignInHeader } from "./sign-in-form";

export const metadata: Metadata = { title: "Sign in" };

export default function SignInPage({ searchParams }: PageProps<"/sign-in">) {
  return (
    <Suspense fallback={<SignInHeader />}>
      <SignIn searchParams={searchParams} />
    </Suspense>
  );
}

async function SignIn({ searchParams }: Pick<PageProps<"/sign-in">, "searchParams">) {
  const { next, failed } = await searchParams;
  return <SignInForm next={safeNextPath(next)} googleFailed={failed === "google"} />;
}
