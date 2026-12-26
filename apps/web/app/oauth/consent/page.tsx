import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";

import { currentAccount } from "@/lib/account";
import { signInPath } from "@/lib/next-path";
import { personClient } from "@/lib/supabase/clients";

import { OpenComposer } from "./open-composer";

export const metadata: Metadata = { title: "Sign in to the app" };

/** Where Supabase sends people who press "Sign in" in the desktop app. */
export default function ConsentPage({ searchParams }: PageProps<"/oauth/consent">) {
  return (
    <main className="mx-auto flex w-full max-w-md flex-col gap-6 px-5 py-12 sm:py-20">
      <h1 className="text-3xl font-semibold tracking-tight">Sign in to the Composer app</h1>
      <Suspense fallback={<p className="text-muted-foreground">Loading…</p>}>
        <Consent searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function Consent({ searchParams }: Pick<PageProps<"/oauth/consent">, "searchParams">) {
  const id = (await searchParams).authorization_id;
  if (typeof id !== "string") return <StartAgain />;

  const account = await currentAccount();
  if (!account) redirect(signInPath(`/oauth/consent?authorization_id=${encodeURIComponent(id)}`));

  const { data } = await (await personClient()).auth.oauth.getAuthorizationDetails(id);
  if (!data) return <StartAgain />;
  // Someone who signed in to the app before isn't asked again.
  return (
    <OpenComposer
      email={account.email}
      authorizationId={id}
      link={"redirect_url" in data ? data.redirect_url : undefined}
    />
  );
}

function StartAgain() {
  return (
    <p className="text-muted-foreground">
      This sign-in has run out. Go back to Composer and press Sign in again.
    </p>
  );
}
